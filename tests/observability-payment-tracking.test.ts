import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * The payment outcome events are the only PostHog events with a correctness
 * requirement: they must reflect a verified server-side payment, never a URL
 * parameter. These are source-contract checks (the component itself needs a
 * DOM); the pure status mapping is covered in observability-posthog.test.ts.
 */

const root = process.cwd();

function read(relativePath: string): string {
  return readFileSync(path.join(root, relativePath), "utf8");
}

describe("payment outcome tracking", () => {
  it("derives the event from the database-rendered order status, not the return URL", () => {
    const page = read("app/checkout/success/page.tsx");
    expect(page).toContain("paymentStatus={view.order.paymentStatus}");
    expect(page).toContain("paymentMethod={paymentMethod}");
    expect(page).toContain("orderId={view.order.id}");

    // `returnStatus` only drives UI hints; it must never be handed to analytics.
    const trackerCall = page.slice(
      page.indexOf("<PaymentOutcomeTracker"),
      page.indexOf("/>", page.indexOf("<PaymentOutcomeTracker")),
    );
    expect(trackerCall).not.toContain("returnStatus");
    expect(trackerCall).not.toContain("searchParams");
  });

  it("is mounted only on the order success page", () => {
    const page = read("app/checkout/success/page.tsx");
    expect(page).toContain("<PaymentOutcomeTracker");
    expect(read("components/payment-outcome-tracker.tsx")).toContain(
      'export function PaymentOutcomeTracker',
    );
  });

  it("deduplicates a repeated mount and waits for consent/SDK readiness", () => {
    const tracker = read("components/payment-outcome-tracker.tsx");
    expect(tracker).toContain("paymentOutcomeEvent(paymentStatus)");
    expect(tracker).toContain("$insert_id");
    expect(tracker).toContain("sessionStorage");
    expect(tracker).toContain("POSTHOG_READY_EVENT");
    expect(tracker).toContain("CONSENT_CHANGE_EVENT");
  });
});
