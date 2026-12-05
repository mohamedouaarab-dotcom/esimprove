/**
 * Pure PostHog event helpers: the event catalog, path-to-event mapping, payment
 * outcome mapping and property sanitisation. Keeping these free of SDK imports
 * makes the privacy rules unit-testable.
 */

export const POSTHOG_EVENT_NAMES = [
  "$pageview",
  "destination_viewed",
  "plan_viewed",
  "cart_item_added",
  "checkout_started",
  "payment_method_selected",
  "payment_successful",
  "payment_failed",
] as const;

export type PostHogEventName = (typeof POSTHOG_EVENT_NAMES)[number];

const EVENT_NAME_SET = new Set<string>(POSTHOG_EVENT_NAMES);

export type PostHogPropertyValue = string | number | boolean | null;

const SENSITIVE_PROPERTY_KEY =
  /pass(word)?|secret|token|authorization|cookie|card|cvv|cvc|iban|ssn|email|phone|address|api[-_]?key|consent|signature|credential/i;

const PROPERTY_KEY_PATTERN = /^[A-Za-z0-9_$]{1,50}$/;

const MAX_PROPERTIES = 20;
const MAX_STRING_LENGTH = 200;

function stripUrlQuery(value: string): string {
  const hashIndex = value.indexOf("#");
  const withoutHash = hashIndex === -1 ? value : value.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  return queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
}

/**
 * Keeps only small, non-sensitive primitives. URLs lose their query string and
 * fragment so a search term, order token or email in a query parameter can
 * never reach PostHog.
 */
export function sanitizePostHogProperties(
  input: Record<string, unknown> | undefined,
): Record<string, PostHogPropertyValue> {
  if (!input) return {};
  const output: Record<string, PostHogPropertyValue> = {};
  let count = 0;

  for (const [key, value] of Object.entries(input)) {
    if (count >= MAX_PROPERTIES) break;
    if (!PROPERTY_KEY_PATTERN.test(key)) continue;
    if (SENSITIVE_PROPERTY_KEY.test(key)) continue;

    if (typeof value === "string") {
      const cleaned = /^(https?:\/\/|\/)/.test(value) ? stripUrlQuery(value) : value;
      output[key] = cleaned.slice(0, MAX_STRING_LENGTH);
    } else if (typeof value === "number") {
      if (Number.isFinite(value)) output[key] = value;
    } else if (typeof value === "boolean" || value === null) {
      output[key] = value;
    } else {
      continue;
    }
    count += 1;
  }

  return output;
}

/**
 * Page-view plus any page-specific event. The caller still sends the first-party
 * analytics event; PostHog uses the same pathname so the two never disagree.
 */
export function postHogEventsForPath(basePath: string): string[] {
  const events: string[] = ["$pageview"];
  if (basePath.startsWith("/destinations/")) events.push("destination_viewed");
  if (basePath.startsWith("/plans/")) events.push("plan_viewed");
  return events;
}

/**
 * Payment analytics are emitted only from a server-rendered order status:
 * `paid` is set exclusively by the verified payment webhook, and `failed` by a
 * verified failure event. A provider return URL is never trusted.
 */
export function paymentOutcomeEvent(
  paymentStatus: string,
): "payment_successful" | "payment_failed" | null {
  if (paymentStatus === "paid") return "payment_successful";
  if (paymentStatus === "failed") return "payment_failed";
  return null;
}

export function isTrackablePostHogEvent(name: string): boolean {
  return EVENT_NAME_SET.has(name);
}

/**
 * `before_send` hook: strips the SDK's person-property payloads and any IP
 * property, and removes query strings from URL properties. It deliberately
 * keeps PostHog's own system properties (`token`, `$lib`, ...) so ingestion
 * continues to work.
 */
export function scrubPostHogEvent<T extends { properties?: Record<string, unknown> }>(
  event: T,
): T {
  const properties = event.properties;
  if (!properties) return event;

  delete properties.$ip;
  delete properties.$set;
  delete properties.$set_once;

  for (const key of [
    "$current_url",
    "$initial_current_url",
    "$referrer",
    "$initial_referrer",
  ]) {
    const value = properties[key];
    if (typeof value === "string") properties[key] = stripUrlQuery(value);
  }

  return event;
}
