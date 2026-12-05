"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Checkout, CheckoutElement, WhopElements } from "@whop/elements-react";
import { loadWhop } from "@whop/elements";
import { RetryIcon } from "@/components/icons";

/** Whop Elements UI languages; anything else (for example Arabic) uses English. */
const WHOP_LOCALES = new Set(["en", "es", "fr"]);

/**
 * Whop's script is fetched the first time the payment step mounts. A slow or
 * dropped first response used to leave the customer on an error screen they had
 * to clear by hand, even though the very next attempt succeeds. Retry quietly
 * (the SDK re-injects its own script tag) before showing anything.
 */
const LOAD_ATTEMPTS = 3;
const LOAD_RETRY_DELAY_MS = [400, 1200];

/**
 * Whop's payment form embedded inside ESIMPROVE's own checkout page, for the
 * checkout configuration the server created for this order. The customer
 * never leaves esimprove.com: card details, Apple Pay and Google Pay are
 * entered in Whop's secure frame on this page, and there is no link to a
 * whop.com page.
 *
 * The configuration carries the server-side price and order references;
 * nothing here can change what is charged. Completion in the browser is never
 * treated as payment: Whop then sends the customer to `returnUrl` (our own
 * success page), which only shows the status our signature-verified webhook
 * recorded.
 */
export function WhopEmbeddedCheckout({
  checkoutConfigurationId,
  environment,
  returnUrl,
  locale,
  labels,
}: {
  checkoutConfigurationId: string;
  environment: "sandbox" | "production";
  returnUrl: string;
  locale: string;
  labels: { loading: string; loadFailed: string; retry: string; sandboxNotice: string };
}) {
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const elements = useMemo(() => loadWhop(), []);
  const whopLocale = (WHOP_LOCALES.has(locale) ? locale : "en") as "en" | "es" | "fr";
  const attempts = useRef(1);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  // A card form is worth waiting for: retry on our own first, and only show the
  // error screen once every quiet attempt has failed.
  const onLoadError = useCallback((_error: unknown, retry?: () => void) => {
    if (typeof retry === "function" && attempts.current < LOAD_ATTEMPTS) {
      const delay = LOAD_RETRY_DELAY_MS[attempts.current - 1] ?? 1200;
      attempts.current += 1;
      setLoading(true);
      retryTimer.current = setTimeout(retry, delay);
      return;
    }
    setFailed(true);
  }, []);

  useEffect(() => () => clearTimeout(retryTimer.current), []);

  return (
    <div className="whop-embed">
      {environment === "sandbox" ? <p className="badge badge-demo whop-embed-sandbox">{labels.sandboxNotice}</p> : null}
      {failed ? (
        <div className="callout callout-warning whop-embed-failed" role="alert">
          <p>{labels.loadFailed}</p>
          <button type="button" className="button button-secondary button-small" onClick={() => window.location.reload()}>
            <RetryIcon className="inline-icon" /> {labels.retry}
          </button>
        </div>
      ) : (
        <>
          {loading ? (
            <div className="whop-embed-loading" role="status">
              <span className="whop-embed-spinner" aria-hidden="true" />
              <span className="muted">{labels.loading}</span>
            </div>
          ) : null}
          <WhopElements
            elements={elements}
            environment={environment}
            locale={whopLocale}
            // ESIMPROVE look: light theme, green accent, soft neutral grays.
            appearance={{ theme: { appearance: "light", accentColor: "green", grayColor: "sage" } }}
            // No Whop advertising pixel on our checkout (no ad tracking
            // without consent). Payment processing is unaffected.
            skipPixel
            onLoadError={onLoadError}
          >
            <Checkout
              checkoutConfiguration={checkoutConfigurationId}
              returnUrl={returnUrl}
              onLoadingChange={(next) => setLoading(Boolean(next))}
            >
              {/* onReady fires once Whop's form is drawn inside our page. */}
              <CheckoutElement onReady={() => setLoading(false)} />
            </Checkout>
          </WhopElements>
        </>
      )}
    </div>
  );
}
