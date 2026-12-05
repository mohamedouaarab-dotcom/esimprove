"use client";

import { useEffect } from "react";
import { CONSENT_CHANGE_EVENT } from "@/lib/legal";
import {
  capturePostHogEvent,
  POSTHOG_READY_EVENT,
} from "@/lib/observability/posthog-client";
import { paymentOutcomeEvent } from "@/lib/observability/posthog-events";

/**
 * Captures a payment outcome only from the server-rendered order status.
 *
 * `paid` is written exclusively by the verified payment webhook and `failed` by
 * a verified failure event, so a provider return URL such as `?status=success`
 * can never produce a success event. The browser must also have granted
 * analytics consent; otherwise the capture is a no-op (and is retried if
 * consent is granted while the page is open).
 */
export function PaymentOutcomeTracker({
  orderId,
  paymentStatus,
  paymentMethod,
  currency,
}: {
  orderId: string;
  paymentStatus: string;
  paymentMethod: "card" | "crypto";
  currency: string;
}) {
  useEffect(() => {
    const event = paymentOutcomeEvent(paymentStatus);
    if (!event) return;
    const eventName = event;

    const storageKey = `es_posthog_${eventName}_${orderId}`;

    function alreadySent(): boolean {
      try {
        return window.sessionStorage.getItem(storageKey) === "1";
      } catch {
        return false;
      }
    }

    function markSent(): void {
      try {
        window.sessionStorage.setItem(storageKey, "1");
      } catch {
        // Storage may be blocked; `$insert_id` still deduplicates server-side.
      }
    }

    function tryCapture(): void {
      if (alreadySent()) return;
      const sent = capturePostHogEvent(eventName, {
        payment_method: paymentMethod,
        currency,
        // Stable id so a refresh or duplicate mount is deduplicated by PostHog.
        $insert_id: `${eventName}:${orderId}`,
      });
      if (sent) markSent();
    }

    tryCapture();
    // Consent can be granted from the banner after this page mounted, and the
    // SDK may finish loading after the first attempt. Retry on both.
    window.addEventListener(CONSENT_CHANGE_EVENT, tryCapture);
    window.addEventListener(POSTHOG_READY_EVENT, tryCapture);
    window.addEventListener("storage", tryCapture);
    return () => {
      window.removeEventListener(CONSENT_CHANGE_EVENT, tryCapture);
      window.removeEventListener(POSTHOG_READY_EVENT, tryCapture);
      window.removeEventListener("storage", tryCapture);
    };
  }, [orderId, paymentStatus, paymentMethod, currency]);

  return null;
}
