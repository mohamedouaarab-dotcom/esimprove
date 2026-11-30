/**
 * Payment-to-delivery timing from existing order events (read-only).
 * Stages: payment confirmed → supplier order placed → eSIM delivered.
 */
import { and, gte, inArray } from "drizzle-orm";
import type { DatabaseExecutor } from "@/lib/db/client";
import { orderEvents } from "@/lib/db/schema";

export interface DeliveryTimingStats {
  orders: number;
  paymentToDelivery: Percentiles | null;
  paymentToSupplierOrder: Percentiles | null;
  supplierOrderToDelivery: Percentiles | null;
  withinTenSeconds: number;
}
export interface Percentiles {
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  maxMs: number;
}

/** Nearest-rank percentile on a sorted array. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const rank = Math.min(sorted.length, Math.max(1, Math.ceil((p / 100) * sorted.length)));
  return sorted[rank - 1]!;
}

export function summarize(values: number[]): Percentiles | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return { p50Ms: percentile(sorted, 50), p95Ms: percentile(sorted, 95), p99Ms: percentile(sorted, 99), maxMs: sorted.at(-1)! };
}

export async function deliveryTimingStats(db: DatabaseExecutor, since: Date): Promise<DeliveryTimingStats> {
  const rows = await db
    .select({ orderId: orderEvents.orderId, type: orderEvents.type, createdAt: orderEvents.createdAt })
    .from(orderEvents)
    .where(
      and(
        gte(orderEvents.createdAt, since),
        inArray(orderEvents.type, ["payment.succeeded", "fulfillment.supplier_ordered", "fulfillment.delivered"]),
      ),
    );
  const byOrder = new Map<string, Record<string, number>>();
  for (const r of rows) {
    const m = byOrder.get(r.orderId) ?? {};
    const t = r.createdAt.getTime();
    if (m[r.type] === undefined || t < m[r.type]!) m[r.type] = t; // first occurrence
    byOrder.set(r.orderId, m);
  }
  const total: number[] = [];
  const toSupplier: number[] = [];
  const supplierToDelivery: number[] = [];
  for (const m of byOrder.values()) {
    const paid = m["payment.succeeded"];
    const ordered = m["fulfillment.supplier_ordered"];
    const delivered = m["fulfillment.delivered"];
    if (paid !== undefined && delivered !== undefined) total.push(Math.max(0, delivered - paid));
    if (paid !== undefined && ordered !== undefined) toSupplier.push(Math.max(0, ordered - paid));
    if (ordered !== undefined && delivered !== undefined) supplierToDelivery.push(Math.max(0, delivered - ordered));
  }
  return {
    orders: total.length,
    paymentToDelivery: summarize(total),
    paymentToSupplierOrder: summarize(toSupplier),
    supplierOrderToDelivery: summarize(supplierToDelivery),
    withinTenSeconds: total.filter((ms) => ms <= 10_000).length,
  };
}
