import { NextResponse, type NextRequest } from "next/server";
import { getDb } from "@/lib/db/client";
import { getCurrentUser } from "@/lib/auth/session";
import { siteUrl } from "@/lib/config";
import { canViewOrder, getOrderById } from "@/lib/orders";
import { readBoundedText } from "@/lib/http/bounded-body";
import { checkRateLimit, requestIpHash } from "@/lib/rate-limit";
import { advanceOrder, getOrderProgress } from "@/lib/order-progress";

/**
 * Live order progress for the order page.
 *
 * POST { token?, verify? } — returns the order's real stage and measured
 * timings, and moves the order forward while the customer waits:
 *  - verify=true on an unpaid card order: asks Whop's authenticated API (never
 *    the browser) whether the payment succeeded; applied like a webhook.
 *  - paid order still being prepared: runs fulfillment for THIS order now
 *    (idempotent; never a second supplier purchase).
 * The response never contains customer data, tokens or activation details.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 2 * 1024;
const ORDER_ID_PATTERN = /^[A-Za-z0-9_-]{1,100}$/;
const noStoreHeaders: Record<string, string> = {
  "Cache-Control": "no-store, max-age=0",
  "X-Robots-Tag": "noindex, nofollow",
};

function json(body: Record<string, unknown>, status = 200, extra: Record<string, string> = {}): NextResponse {
  return NextResponse.json(body, { status, headers: { ...noStoreHeaders, ...extra } });
}

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === request.headers.get("host") || originHost === new URL(siteUrl).host;
  } catch {
    return false;
  }
}

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(request)) return json({ ok: false, error: "forbidden" }, 403);
  const { id: orderId } = await context.params;
  if (!ORDER_ID_PATTERN.test(orderId)) return json({ ok: false, error: "not_found" }, 404);

  let body: unknown;
  try {
    const text = await readBoundedText(request, MAX_BODY_BYTES);
    if (text === null) return json({ ok: false, error: "payload_too_large" }, 413);
    body = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    return json({ ok: false, error: "invalid_json" }, 400);
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ ok: false, error: "invalid_payload" }, 400);
  const input = body as { token?: unknown; verify?: unknown };
  const token =
    typeof input.token === "string" && input.token.length > 0 && input.token.length <= 500 ? input.token : null;
  const wantsVerify = input.verify === true;

  const db = await getDb();
  const ip = requestIpHash(request.headers);
  try {
    const ipRate = await checkRateLimit(db, `progress:ip:${ip}`, 180, 60);
    const orderRate = await checkRateLimit(db, `progress:order:${orderId}:${ip}`, 60, 60);
    if (!ipRate.allowed || !orderRate.allowed) {
      return json({ ok: false, error: "rate_limited" }, 429, { "Retry-After": "10" });
    }
  } catch {
    return json({ ok: false, error: "unavailable" }, 503);
  }

  try {
    const order = await getOrderById(db, orderId);
    if (!order) return json({ ok: false, error: "not_found" }, 404);
    const user = await getCurrentUser();
    const allowed = await canViewOrder(db, order, { userId: user?.id ?? null, role: user?.role ?? null, token });
    if (!allowed) return json({ ok: false, error: "not_found" }, 404);

    // Provider calls are throttled per order, shared by all tabs/clicks:
    // at most one Whop lookup every 3 s and one fulfillment run every 2 s.
    const verifyAllowed = wantsVerify && (await checkRateLimit(db, `progress:whop:${orderId}`, 1, 3)).allowed;
    const current = await getOrderProgress(db, orderId);
    const needsDelivery = current?.stage === "payment_confirmed" || current?.stage === "preparing";
    const deliveryAllowed = needsDelivery && (await checkRateLimit(db, `progress:fulfil:${orderId}`, 1, 2)).allowed;

    const progress =
      verifyAllowed || deliveryAllowed
        ? await advanceOrder(db, orderId, { verifyPayment: verifyAllowed, allocationWaitMs: 6_000 })
        : current;
    if (!progress) return json({ ok: false, error: "not_found" }, 404);
    return json({ ok: true, progress, verifyThrottled: wantsVerify && !verifyAllowed });
  } catch (error) {
    console.error("Order progress failed", error instanceof Error ? error.name : "unknown error");
    return json({ ok: false, error: "progress_failed" }, 500);
  }
}

export function GET() {
  return json({ ok: false, error: "method_not_allowed" }, 405);
}
