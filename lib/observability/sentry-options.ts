import type { Breadcrumb, Event } from "@sentry/nextjs";
import type { EnvLike } from "./env";

/**
 * Shared, side-effect-free Sentry configuration.
 *
 * The SDK is optional: when no DSN is configured every helper below produces a
 * disabled client, so the app keeps working exactly as before. Nothing in this
 * module calls `Sentry.init`; the runtime entry points in
 * `instrumentation.ts` / `instrumentation-client.ts` do that.
 */

export interface SentryOptionsInput {
  dsn?: string | null;
  environment?: string | null;
  release?: string | null;
  tracesSampleRate?: number | string | null;
  debug?: boolean;
}

const SENSITIVE_HEADER_KEYS = new Set([
  "authorization",
  "cookie",
  "proxy-authorization",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-es-consent-id",
  "x-whop-signature",
  "whop-signature",
]);

const SENSITIVE_KEY_PATTERN =
  /pass(word)?|secret|token|authorization|cookie|card|cvv|cvc|iban|ssn|email|phone|address|api[-_]?key|consent|signature|credential/i;

const MAX_SCRUB_DEPTH = 4;

export function sentryDsn(env: EnvLike = process.env): string | undefined {
  const value = env.SENTRY_DSN?.trim() || env.NEXT_PUBLIC_SENTRY_DSN?.trim();
  return value || undefined;
}

export function sentryEnvironmentName(env: EnvLike = process.env): string {
  return (
    env.SENTRY_ENVIRONMENT?.trim() ||
    env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() ||
    env.APP_ENV?.trim() ||
    env.NODE_ENV?.trim() ||
    "local"
  );
}

export function sentryTracesSampleRate(
  raw: number | string | null | undefined,
  environment = "local",
): number {
  if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) return Math.min(1, Math.max(0, parsed));
  }
  // Performance data is useful in production but must not be a surprise cost.
  // Preview, staging, local and test default to no tracing.
  return environment === "production" ? 0.1 : 0;
}

/** Removes a query string and fragment from a URL or path. */
export function stripQueryAndFragment(value: string): string {
  const hashIndex = value.indexOf("#");
  const withoutHash = hashIndex === -1 ? value : value.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf("?");
  return queryIndex === -1 ? withoutHash : withoutHash.slice(0, queryIndex);
}

function redactValue(value: unknown, depth: number): unknown {
  if (depth > MAX_SCRUB_DEPTH) return "[Filtered]";
  if (typeof value === "string") {
    return /^(https?:\/\/|\/)/.test(value) ? stripQueryAndFragment(value) : value;
  }
  if (Array.isArray(value)) return value.map((item) => redactValue(item, depth + 1));
  if (value && typeof value === "object") {
    return redactRecord(value as Record<string, unknown>, depth + 1);
  }
  return value;
}

function redactRecord(
  record: Record<string, unknown>,
  depth = 0,
): Record<string, unknown> {
  const output: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      output[key] = "[Filtered]";
      continue;
    }
    output[key] = redactValue(value, depth);
  }
  return output;
}

/**
 * Removes customer data from an error or transaction event before it leaves the
 * process. The default Sentry request integration can attach cookies, headers,
 * bodies and query strings; all of those are removed here.
 */
export function scrubSentryEvent<T extends Event>(event: T): T {
  if (event.request) {
    delete event.request.cookies;
    delete event.request.data;
    delete event.request.query_string;
    if (event.request.headers) {
      for (const key of Object.keys(event.request.headers)) {
        if (SENSITIVE_HEADER_KEYS.has(key.toLowerCase())) {
          delete event.request.headers[key];
        }
      }
    }
    if (event.request.env) {
      for (const key of Object.keys(event.request.env)) {
        if (/^(REMOTE_ADDR|HTTP_COOKIE|HTTP_AUTHORIZATION|HTTP_X_API_KEY)$/i.test(key)) {
          delete event.request.env[key];
        }
      }
    }
    if (typeof event.request.url === "string") {
      event.request.url = stripQueryAndFragment(event.request.url);
    }
  }

  // Never keep an email, username, IP address or any other user identity.
  delete event.user;

  if (typeof event.transaction === "string") {
    event.transaction = stripQueryAndFragment(event.transaction);
  }
  if (event.extra) event.extra = redactRecord(event.extra);
  if (event.contexts) {
    event.contexts = redactRecord(event.contexts) as typeof event.contexts;
  }
  if (event.tags) {
    event.tags = redactRecord(event.tags) as typeof event.tags;
  }
  if (event.breadcrumbs) {
    event.breadcrumbs = event.breadcrumbs
      .map((breadcrumb) => scrubSentryBreadcrumb(breadcrumb))
      .filter((breadcrumb): breadcrumb is Breadcrumb => breadcrumb !== null);
  }
  return event;
}

/**
 * Console and input breadcrumbs are the most likely place for a customer's
 * message, email or card data to leak. Drop them entirely; scrub URLs in the
 * remaining breadcrumbs.
 */
export function scrubSentryBreadcrumb(breadcrumb: Breadcrumb): Breadcrumb | null {
  const category = breadcrumb.category ?? "";
  if (category === "console" || category === "ui.input") return null;
  if (breadcrumb.data) {
    breadcrumb.data = redactRecord(breadcrumb.data);
  }
  return breadcrumb;
}

/**
 * Builds the options shared by the browser, Node and Edge SDKs. `enabled`
 * follows the DSN, so an unconfigured deployment is a true no-op.
 */
export function buildSentryOptions(input: SentryOptionsInput = {}) {
  const dsn = input.dsn?.trim() || undefined;
  const environment =
    input.environment?.trim() ||
    process.env.SENTRY_ENVIRONMENT?.trim() ||
    process.env.APP_ENV?.trim() ||
    process.env.NODE_ENV?.trim() ||
    "local";
  const tracesSampleRate = sentryTracesSampleRate(input.tracesSampleRate, environment);
  const release = input.release?.trim() || process.env.SENTRY_RELEASE?.trim() || undefined;

  return {
    dsn,
    enabled: Boolean(dsn),
    environment,
    release,
    tracesSampleRate,
    // Sentry must never attach IP addresses, cookies or request bodies itself.
    sendDefaultPii: false,
    maxBreadcrumbs: 50,
    debug: input.debug === true,
    beforeSend: scrubSentryEvent,
    beforeSendTransaction: scrubSentryEvent,
    beforeBreadcrumb: scrubSentryBreadcrumb,
    initialScope: {
      tags: { app: "esimprove" },
    },
  };
}
