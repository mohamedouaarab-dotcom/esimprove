/**
 * Ultra-fast checkout → eSIM delivery, with MOCKED Whop and MOCKED supplier.
 * Nothing here contacts Whop or eSIM Access, spends balance, or charges anyone.
 */
import { createHmac } from "node:crypto";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import type { DatabaseHandle } from "@/lib/db/client";
import { esims, fulfillmentJobs, orderEvents, orderItems, orders, payments, plans } from "@/lib/db/schema";
import { addCartItem, getOrCreateCart } from "@/lib/cart";
import { createCheckout } from "@/lib/checkout";
import { newId } from "@/lib/ids";
import { handleWhopWebhook } from "@/lib/payments/whop-webhooks";
import { runOutboxAndJobs, setFulfillmentSleepForTests } from "@/lib/fulfillment";
import { setSupplierAdapterOverride } from "@/lib/integrations/supplier";
import { setSupplierBalanceFetcherOverride } from "@/lib/fulfillment-readiness";
import { setWhopPaidPaymentFinderOverride } from "@/lib/integrations/payment/whop";
import { esimAccessError } from "@/lib/integrations/supplier/esimaccess-orders";
import { ProviderError, type CreateSupplierOrderInput, type SupplierAdapter, type SupplierEsim } from "@/lib/integrations/supplier/types";
import { advanceOrder, getOrderProgress, stageFor } from "@/lib/order-progress";
import { deliveryTimingStats, percentile, summarize } from "@/lib/delivery-metrics";
import { makeTestDb } from "./helpers/db";

const SECRET = "ws_synthetic_instant_secret_not_real";
let seq = 0;
const nextId = () => `msg_inst${String(++seq).padStart(6, "0")}`;
function sign(body: string, webhookId: string) {
  const ts = String(Math.floor(Date.now() / 1000));
  const sig = createHmac("sha256", Buffer.from(SECRET, "utf8")).update(`${webhookId}.${ts}.${body}`).digest("base64");
  return { "webhook-id": webhookId, "webhook-timestamp": ts, "webhook-signature": `v1,${sig}` };
}
const money = (minor: number) => ({ amount: (minor / 100).toFixed(2), currency: "usd", decimals: 2, display_decimals: 2 });

let profileNo = 1;
function profile(): SupplierEsim {
  const tail = String(profileNo++).padStart(4, "0");
  return { supplierEsimId: `2611300000${tail}`, iccid: `894310817000099${tail}`, lpa: `LPA:1$rsp.example.test$M${tail}`, smdpAddress: "rsp.example.test", matchingId: `M${tail}`, status: "GOT_RESOURCE" };
}

/** In-memory supplier: idempotent by transaction id, configurable allocation/failures. */
class FakeSupplier implements SupplierAdapter {
  readonly key = "esimaccess";
  readonly mode = "live" as const;
  readonly isMock = false;
  readonly capabilities = { createOrder: true };
  readonly retry = { maxAttempts: 3, baseDelayMs: 1, maxDelayMs: 1, backoffMultiplier: 1 };
  readonly timeoutMs = 1000;
  readonly apiVersion = "fake";
  orders = new Map<string, { orderNo: string; checks: number; count: number }>();
  createCalls: CreateSupplierOrderInput[] = [];
  allocationPolls = 0;
  createFails: ProviderError | null = null;
  getFailsOnce: ProviderError | null = null;
  createDelayMs = 0;

  async createOrder(input: CreateSupplierOrderInput) {
    this.createCalls.push(input);
    if (this.createDelayMs) await new Promise((r) => setTimeout(r, this.createDelayMs));
    if (this.createFails) throw this.createFails;
    const existing = this.orders.get(input.transactionId);
    if (existing) return { supplierOrderId: existing.orderNo, status: "ordered", esims: [] };
    const orderNo = `B${this.orders.size + 1}${Date.now()}`;
    this.orders.set(input.transactionId, { orderNo, checks: 0, count: input.quantity });
    return { supplierOrderId: orderNo, status: "ordered", esims: [] };
  }
  async getEsims(orderNo: string) {
    if (this.getFailsOnce) {
      const e = this.getFailsOnce;
      this.getFailsOnce = null;
      throw e;
    }
    const o = [...this.orders.values()].find((x) => x.orderNo === orderNo);
    if (!o) throw new ProviderError("supplier_error", "unknown order", false);
    o.checks += 1;
    if (o.checks <= this.allocationPolls) throw esimAccessError("200010", "Profile is being downloaded");
    return Array.from({ length: o.count }, () => profile());
  }
  async getOrder(orderNo: string) {
    return { supplierOrderId: orderNo, status: "allocated", esims: await this.getEsims(orderNo) };
  }
  async healthCheck() {
    return { ok: true, message: "fake", checkedAt: new Date() };
  }
}

describe("instant checkout → eSIM delivery (mocked Whop + supplier)", () => {
  let handle: DatabaseHandle;
  let planId: string;
  let supplier: FakeSupplier;

  beforeAll(async () => {
    // Simulated supplier balance for the checkout guard (no supplier call).
    setSupplierBalanceFetcherOverride(async () => 1_000_000);
    handle = await makeTestDb();
    const base = (await handle.db.select().from(plans).limit(1))[0]!;
    planId = newId("plan");
    await handle.db.insert(plans).values({ ...base, id: planId, slug: "esim-tr-05-7-instant", name: "Turkey 500MB 7Days", supplierKey: "esimaccess", supplierProductId: "PRC9WA4Z0", costMinor: 30, priceMinor: 376, status: "published", isDemo: false, supplierMetadata: { dataType: 1 } });
  }, 180_000);
  afterEach(() => {
    setSupplierAdapterOverride(null);
    setWhopPaidPaymentFinderOverride(null);
    setFulfillmentSleepForTests(null);
  });
  afterAll(async () => {
    setSupplierBalanceFetcherOverride(null);
    await handle.close();
  });

  function useSupplier(configure?: (s: FakeSupplier) => void) {
    supplier = new FakeSupplier();
    configure?.(supplier);
    setSupplierAdapterOverride(() => supplier);
    return supplier;
  }

  /** Guest card order awaiting payment (local Whop payment row, checkout ch_…). */
  async function cardOrder(key: string) {
    const db = handle.db;
    const cart = await getOrCreateCart(db);
    await addCartItem(db, cart.cartId, planId, 1);
    const r = await createCheckout(db, { cartToken: cart.token, email: "", name: "", country: "", idempotencyKey: key });
    const localPaymentId = newId("pay");
    const checkoutId = `ch_${key.replace(/[^a-z0-9]/gi, "")}`;
    await db.insert(payments).values({ id: localPaymentId, orderId: r.orderId, provider: "whop", providerPaymentId: checkoutId, status: "pending", amountMinor: r.totalMinor, currency: r.currency, checkoutUrl: "https://whop.example/checkout" });
    return { orderId: r.orderId, localPaymentId, checkoutId, whopPaymentId: `pay_${key.replace(/[^a-z0-9]/gi, "")}`, amountMinor: r.totalMinor };
  }
  type CardOrder = Awaited<ReturnType<typeof cardOrder>>;

  /** The Payment object Whop's API / webhook returns for that order. */
  const whopPayment = (o: CardOrder, overrides: Record<string, unknown> = {}) => ({
    id: o.whopPaymentId,
    status: "paid",
    currency: "usd",
    total: money(o.amountMinor),
    subtotal: money(o.amountMinor),
    tax_amount: null,
    tax_behavior: null,
    checkout_configuration_id: o.checkoutId,
    product_id: null,
    metadata: { orderId: o.orderId, planId, esimprove_payment_id: o.localPaymentId },
    ...overrides,
  });

  const webhook = (o: CardOrder, id = nextId()) => {
    const body = JSON.stringify({ id, api_version: "v1", api_version_date: "2026-11-23-3", timestamp: new Date().toISOString(), type: "payment.succeeded", data: whopPayment(o) });
    return handleWhopWebhook(handle.db, body, sign(body, id), SECRET, { runFulfillment: false });
  };
  const order = async (id: string) => (await handle.db.select().from(orders).where(eq(orders.id, id)))[0]!;
  const issued = async (id: string) => {
    const items = await handle.db.select().from(orderItems).where(eq(orderItems.orderId, id));
    return handle.db.select().from(esims).where(eq(esims.orderItemId, items[0]!.id));
  };

  it("payment verified via webhook → delivered immediately when the profile is ready (measured)", async () => {
    useSupplier();
    const o = await cardOrder("inst-ready");
    const t0 = Date.now();
    await webhook(o);
    await runOutboxAndJobs(handle.db); // what the webhook route does right after responding
    const elapsed = Date.now() - t0;
    expect((await order(o.orderId)).fulfillmentStatus).toBe("delivered");
    expect(await issued(o.orderId)).toHaveLength(1);
    expect(supplier.createCalls).toHaveLength(1);
    const progress = await getOrderProgress(handle.db, o.orderId);
    expect(progress?.stage).toBe("ready");
    expect(progress?.durations.paymentToDeliveryMs).not.toBeNull();
    expect(elapsed).toBeLessThan(10_000);
  });

  it("customer clicks 'I've paid' before the provider confirms → stays unpaid, nothing ordered", async () => {
    useSupplier();
    setWhopPaidPaymentFinderOverride(async () => null); // provider has no paid payment yet
    const o = await cardOrder("inst-early");
    const p = await advanceOrder(handle.db, o.orderId, { verifyPayment: true });
    expect(p?.stage).toBe("awaiting_payment");
    expect((await order(o.orderId)).paymentStatus).toBe("pending");
    expect(supplier.createCalls).toHaveLength(0);
  });

  it("a provider record that is not 'paid' (or for another order) is never accepted", async () => {
    useSupplier();
    const o = await cardOrder("inst-notpaid");
    setWhopPaidPaymentFinderOverride(async () => whopPayment(o, { status: "open" }));
    expect((await advanceOrder(handle.db, o.orderId, { verifyPayment: true }))?.stage).toBe("awaiting_payment");
    setWhopPaidPaymentFinderOverride(async () => whopPayment(o, { metadata: { orderId: "order_someoneelse", esimprove_payment_id: o.localPaymentId } }));
    expect((await advanceOrder(handle.db, o.orderId, { verifyPayment: true }))?.stage).toBe("awaiting_payment");
    setWhopPaidPaymentFinderOverride(async () => whopPayment(o, { total: money(o.amountMinor - 100), subtotal: money(o.amountMinor - 100) }));
    expect((await advanceOrder(handle.db, o.orderId, { verifyPayment: true }))?.stage).toBe("awaiting_payment");
    expect(supplier.createCalls).toHaveLength(0);
  });

  it("'I've paid' with a confirmed provider payment → paid and delivered in the same call", async () => {
    useSupplier();
    const o = await cardOrder("inst-verify");
    setWhopPaidPaymentFinderOverride(async () => whopPayment(o));
    const p = await advanceOrder(handle.db, o.orderId, { verifyPayment: true });
    expect(p?.stage).toBe("ready");
    expect(supplier.createCalls).toHaveLength(1);
  });

  it("webhook arrives before the customer returns → the page just shows ready", async () => {
    useSupplier();
    const o = await cardOrder("inst-webhook-first");
    await webhook(o);
    await runOutboxAndJobs(handle.db);
    const p = await advanceOrder(handle.db, o.orderId, { verifyPayment: true });
    expect(p?.stage).toBe("ready");
    expect(supplier.createCalls).toHaveLength(1);
  });

  it("duplicate verification clicks and duplicate webhooks → paid once, one supplier order", async () => {
    useSupplier();
    const o = await cardOrder("inst-dupes");
    setWhopPaidPaymentFinderOverride(async () => whopPayment(o));
    await Promise.all([1, 2, 3, 4].map(() => advanceOrder(handle.db, o.orderId, { verifyPayment: true })));
    const id = nextId();
    await webhook(o, id);
    await webhook(o, id); // same delivery retried
    await webhook(o); // a second delivery id for the same payment
    await runOutboxAndJobs(handle.db);
    expect(supplier.createCalls).toHaveLength(1);
    expect(await issued(o.orderId)).toHaveLength(1);
    const succeeded = await handle.db.select().from(orderEvents).where(and(eq(orderEvents.orderId, o.orderId), eq(orderEvents.type, "payment.succeeded")));
    expect(succeeded).toHaveLength(1);
  });

  it("supplier profile delayed a few checks → delivered within the same run by short re-checks", async () => {
    useSupplier((s) => (s.allocationPolls = 3));
    const waits: number[] = [];
    setFulfillmentSleepForTests(async (ms) => void waits.push(ms));
    const o = await cardOrder("inst-delayed");
    await webhook(o);
    await runOutboxAndJobs(handle.db);
    expect((await order(o.orderId)).fulfillmentStatus).toBe("delivered");
    expect(waits.length).toBe(3);
    expect(waits.reduce((a, b) => a + b, 0)).toBeLessThan(10_000);
    expect(supplier.createCalls).toHaveLength(1);
  });

  it("supplier still allocating after the budget → shows 'preparing', never re-orders, delivers later", async () => {
    useSupplier((s) => (s.allocationPolls = 50));
    const o = await cardOrder("inst-slow");
    await webhook(o);
    await runOutboxAndJobs(handle.db);
    expect((await getOrderProgress(handle.db, o.orderId))?.stage).toBe("preparing");
    const job = (await handle.db.select().from(fulfillmentJobs).where(eq(fulfillmentJobs.orderId, o.orderId)))[0]!;
    expect(job.status).toBe("queued");
    expect(job.nextAttemptAt.getTime() - Date.now()).toBeLessThanOrEqual(3_100);
    supplier.allocationPolls = 0;
    await handle.db.update(fulfillmentJobs).set({ nextAttemptAt: new Date(0) }).where(eq(fulfillmentJobs.orderId, o.orderId));
    expect((await advanceOrder(handle.db, o.orderId, { verifyPayment: false }))?.stage).toBe("ready");
    expect(supplier.createCalls).toHaveLength(1);
  });

  it("supplier API timeout → retried safely with the same transaction, no double purchase", async () => {
    useSupplier((s) => (s.getFailsOnce = new ProviderError("timeout", "supplier timed out", true)));
    const o = await cardOrder("inst-timeout");
    await webhook(o);
    await runOutboxAndJobs(handle.db);
    expect((await order(o.orderId)).fulfillmentStatus).not.toBe("delivered");
    await handle.db.update(fulfillmentJobs).set({ nextAttemptAt: new Date(0) }).where(eq(fulfillmentJobs.orderId, o.orderId));
    await advanceOrder(handle.db, o.orderId, { verifyPayment: false });
    expect((await order(o.orderId)).fulfillmentStatus).toBe("delivered");
    expect(supplier.createCalls).toHaveLength(1); // the recorded supplier order was reused
  });

  it("supplier refuses the order → honest 'needs attention', never a false success", async () => {
    useSupplier((s) => (s.createFails = new ProviderError("insufficient_balance", "balance too low", false)));
    const o = await cardOrder("inst-fail");
    await webhook(o);
    await runOutboxAndJobs(handle.db);
    const p = await getOrderProgress(handle.db, o.orderId);
    expect(["needs_attention", "preparing", "payment_confirmed"]).toContain(p?.stage);
    expect(p?.stage).not.toBe("ready");
    expect(await issued(o.orderId)).toHaveLength(0);
  });

  it("concurrent fulfillment attempts (webhook worker + several open tabs) → exactly one purchase", async () => {
    useSupplier((s) => (s.createDelayMs = 30));
    const o = await cardOrder("inst-concurrent");
    await webhook(o);
    await Promise.all([
      runOutboxAndJobs(handle.db),
      advanceOrder(handle.db, o.orderId, { verifyPayment: false }),
      advanceOrder(handle.db, o.orderId, { verifyPayment: false }),
      advanceOrder(handle.db, o.orderId, { verifyPayment: false }),
    ]);
    await handle.db.update(fulfillmentJobs).set({ nextAttemptAt: new Date(0) }).where(eq(fulfillmentJobs.orderId, o.orderId));
    await advanceOrder(handle.db, o.orderId, { verifyPayment: false });
    expect(supplier.createCalls).toHaveLength(1);
    expect(await issued(o.orderId)).toHaveLength(1);
    expect((await order(o.orderId)).fulfillmentStatus).toBe("delivered");
  });

  it("realistic latency profile: real waits, simulated supplier latency (10 concurrent orders)", async () => {
    class SlowSupplier extends FakeSupplier {
      override async createOrder(input: CreateSupplierOrderInput) {
        await new Promise((r) => setTimeout(r, 400)); // supplier order API
        return super.createOrder(input);
      }
      override async getEsims(orderNo: string) {
        await new Promise((r) => setTimeout(r, 300)); // profile query API
        return super.getEsims(orderNo);
      }
    }
    supplier = new SlowSupplier();
    supplier.allocationPolls = 2; // profile assigned on the 3rd check
    setSupplierAdapterOverride(() => supplier);
    setFulfillmentSleepForTests((ms) => new Promise((r) => setTimeout(r, ms)));
    const created = [];
    for (let i = 0; i < 10; i += 1) created.push(await cardOrder(`inst-bench-${i}`));
    const since = new Date();
    for (const o of created) await webhook(o);
    // Each order is driven by its own page request, concurrently.
    await Promise.all(created.map((o) => advanceOrder(handle.db, o.orderId, { verifyPayment: false, allocationWaitMs: 6_000 })));
    for (const o of created) expect((await order(o.orderId)).fulfillmentStatus).toBe("delivered");
    expect(supplier.createCalls).toHaveLength(10);
    const stats = await deliveryTimingStats(handle.db, since);
    console.log("[timing] realistic simulated payment→delivery:", JSON.stringify(stats));
    expect(stats.orders).toBe(10);
    expect(stats.paymentToDelivery!.p95Ms).toBeLessThan(10_000);
  }, 60_000);

  it("reports payment-to-delivery percentiles from recorded events", async () => {
    const stats = await deliveryTimingStats(handle.db, new Date(Date.now() - 60 * 60 * 1000));
    expect(stats.orders).toBeGreaterThanOrEqual(5);
    expect(stats.paymentToDelivery?.p50Ms).toBeGreaterThanOrEqual(0);
    expect(stats.paymentToDelivery!.p95Ms).toBeGreaterThanOrEqual(stats.paymentToDelivery!.p50Ms);
    console.log("[timing] mocked payment→delivery:", JSON.stringify(stats));
  });
});

describe("stage mapping and percentile math", () => {
  it("never reports success unless the eSIM is delivered", () => {
    expect(stageFor("pending", "not_started")).toBe("awaiting_payment");
    expect(stageFor("paid", "queued")).toBe("payment_confirmed");
    expect(stageFor("paid", "provisioning")).toBe("preparing");
    expect(stageFor("paid", "delivered")).toBe("ready");
    expect(stageFor("paid", "manual_review")).toBe("needs_attention");
    expect(stageFor("paid", "failed")).toBe("needs_attention");
    expect(stageFor("failed", "not_started")).toBe("payment_failed");
    expect(stageFor("refunded", "delivered")).toBe("closed");
  });
  it("computes nearest-rank percentiles", () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(v, 50)).toBe(50);
    expect(percentile(v, 95)).toBe(95);
    expect(percentile(v, 99)).toBe(99);
    expect(summarize([])).toBeNull();
  });
});
