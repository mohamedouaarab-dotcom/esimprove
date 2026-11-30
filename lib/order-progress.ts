/**
 * Live order progress: one place that (1) states where an order really is and
 * (2) moves it forward while the customer waits on the order page.
 *
 * Accuracy rules:
 * - A stage is derived ONLY from stored, verified state. A customer click
 *   never marks anything paid; it only asks the server to check the provider.
 * - Card payments are confirmed by the signed Whop webhook (primary) or by an
 *   authenticated Whop API lookup (fallback). Both go through applyPaymentEvent
 *   with identical amount/currency/product/checkout checks and once-only
 *   processing.
 * - Fulfillment uses the same job engine as the background worker (job lease,
 *   FOR UPDATE SKIP LOCKED, idempotent supplier transaction id), so concurrent
 *   calls can never buy a second eSIM.
 */
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import { orderEvents, orders, payments } from "@/lib/db/schema";
import { sha256Hex } from "@/lib/crypto";

export type ProgressStage =
  | "awaiting_payment"
  | "payment_confirmed"
  | "preparing"
  | "ready"
  | "needs_attention"
  | "payment_failed"
  | "closed";

export interface OrderProgress {
  stage: ProgressStage;
  paymentStatus: string;
  fulfillmentStatus: string;
  /** ISO timestamps of the milestones that have happened. */
  timeline: {
    createdAt: string;
    paidAt: string | null;
    supplierOrderedAt: string | null;
    deliveredAt: string | null;
  };
  /** Measured durations in ms (null until both ends exist). */
  durations: {
    paymentToDeliveryMs: number | null;
    paymentToSupplierOrderMs: number | null;
    supplierOrderToDeliveryMs: number | null;
  };
  /** True while the page should keep checking. */
  live: boolean;
  /** The order is paid (or payable) by card through Whop. */
  cardPayment: boolean;
}

const PREPARING = new Set(["not_started", "queued", "provisioning"]);
const ATTENTION = new Set(["failed", "manual_review", "under_investigation"]);

export function stageFor(paymentStatus: string, fulfillmentStatus: string): ProgressStage {
  if (paymentStatus === "pending" || paymentStatus === "authorized") return "awaiting_payment";
  if (paymentStatus === "failed" || paymentStatus === "cancelled") return "payment_failed";
  if (paymentStatus !== "paid") return "closed"; // refunded, disputed, …
  if (fulfillmentStatus === "delivered" || fulfillmentStatus === "ready") return "ready";
  if (ATTENTION.has(fulfillmentStatus)) return "needs_attention";
  if (fulfillmentStatus === "provisioning") return "preparing";
  return PREPARING.has(fulfillmentStatus) ? "payment_confirmed" : "preparing";
}

const diff = (a: Date | null, b: Date | null) => (a && b ? Math.max(0, b.getTime() - a.getTime()) : null);

export async function getOrderProgress(db: Database, orderId: string): Promise<OrderProgress | null> {
  const order = (await db.select().from(orders).where(eq(orders.id, orderId)).limit(1))[0];
  if (!order) return null;
  const events = await db
    .select({ type: orderEvents.type, createdAt: orderEvents.createdAt })
    .from(orderEvents)
    .where(
      and(
        eq(orderEvents.orderId, orderId),
        inArray(orderEvents.type, ["payment.succeeded", "fulfillment.supplier_ordered", "fulfillment.delivered"]),
      ),
    )
    .orderBy(asc(orderEvents.createdAt));
  const first = (type: string) => events.find((e) => e.type === type)?.createdAt ?? null;
  const paidAt = order.paidAt ?? first("payment.succeeded");
  const supplierOrderedAt = first("fulfillment.supplier_ordered");
  const deliveredAt = first("fulfillment.delivered");
  const stage = stageFor(order.paymentStatus, order.fulfillmentStatus);
  const cardPayment =
    (
      await db
        .select({ id: payments.id })
        .from(payments)
        .where(and(eq(payments.orderId, orderId), eq(payments.provider, "whop")))
        .limit(1)
    ).length > 0;
  return {
    stage,
    paymentStatus: order.paymentStatus,
    fulfillmentStatus: order.fulfillmentStatus,
    timeline: {
      createdAt: order.createdAt.toISOString(),
      paidAt: paidAt?.toISOString() ?? null,
      supplierOrderedAt: supplierOrderedAt?.toISOString() ?? null,
      deliveredAt: deliveredAt?.toISOString() ?? null,
    },
    durations: {
      paymentToDeliveryMs: diff(paidAt, deliveredAt),
      paymentToSupplierOrderMs: diff(paidAt, supplierOrderedAt),
      supplierOrderToDeliveryMs: diff(supplierOrderedAt, deliveredAt),
    },
    live: stage === "awaiting_payment" || stage === "payment_confirmed" || stage === "preparing",
    cardPayment,
  };
}

/**
 * Card fallback for "I've paid — verify payment": asks Whop's authenticated API
 * whether this order's payment succeeded and, if so, applies it exactly like a
 * verified webhook. Returns true when the order is (now) paid.
 */
export async function verifyCardPaymentNow(db: Database, orderId: string): Promise<boolean> {
  const order = (await db.select().from(orders).where(eq(orders.id, orderId)).limit(1))[0];
  if (!order) return false;
  if (order.paymentStatus === "paid") return true;
  if (order.paymentStatus !== "pending" && order.paymentStatus !== "authorized") return false;
  const payment = (
    await db
      .select()
      .from(payments)
      .where(and(eq(payments.orderId, orderId), eq(payments.provider, "whop")))
      .orderBy(asc(payments.createdAt))
  ).at(-1);
  if (!payment || payment.status === "paid") return payment?.status === "paid";

  const { findWhopPaymentForLocalPayment } = await import("@/lib/integrations/payment/whop");
  const raw = await findWhopPaymentForLocalPayment({
    internalPaymentId: payment.id,
    checkoutConfigurationId: payment.providerPaymentId.startsWith("ch_") ? payment.providerPaymentId : null,
    createdAfter: payment.createdAt,
  });
  if (!raw) return false;

  const { whopApiPaymentToEvent } = await import("@/lib/integrations/payment/whop-webhook");
  const event = whopApiPaymentToEvent(raw);
  if (!event || event.orderId !== orderId || event.internalPaymentId !== payment.id) return false;

  const { getWhopRuntimeConfig } = await import("@/lib/integrations/payment/whop");
  const expectedProduct = getWhopRuntimeConfig().productId;
  if (!event.reviewReason && expectedProduct && event.productId && event.productId !== expectedProduct) {
    event.reviewReason = "Payment is for a different Whop product than WHOP_PRODUCT_ID";
  }
  const { applyPaymentEvent } = await import("@/lib/payments");
  await applyPaymentEvent(db, "whop", event, sha256Hex(JSON.stringify(raw)), { runFulfillment: false });
  const after = (await db.select({ s: orders.paymentStatus }).from(orders).where(eq(orders.id, orderId)).limit(1))[0];
  return after?.s === "paid";
}

/**
 * Called by the order page. Verifies a pending card payment when asked, then
 * delivers a paid order straight away. Never throws for provider problems;
 * the stored state (and therefore the page) stays accurate either way.
 */
export async function advanceOrder(
  db: Database,
  orderId: string,
  options: { verifyPayment: boolean; allocationWaitMs?: number },
): Promise<OrderProgress | null> {
  let progress = await getOrderProgress(db, orderId);
  if (!progress) return null;

  if (progress.stage === "awaiting_payment" && options.verifyPayment) {
    try {
      await verifyCardPaymentNow(db, orderId);
    } catch (error) {
      console.error("Card payment verification failed", error instanceof Error ? error.name : "unknown error");
    }
    progress = (await getOrderProgress(db, orderId)) ?? progress;
  }

  if (progress.stage === "payment_confirmed" || progress.stage === "preparing") {
    try {
      const { runFulfillmentForOrder } = await import("@/lib/fulfillment");
      await runFulfillmentForOrder(db, orderId, { allocationWaitMs: options.allocationWaitMs });
    } catch (error) {
      console.error("On-demand fulfillment failed", error instanceof Error ? error.name : "unknown error");
    }
    progress = (await getOrderProgress(db, orderId)) ?? progress;
  }
  return progress;
}
