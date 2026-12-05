import { captureRequestError } from "@sentry/nextjs";
import { initSentryServer } from "./lib/observability/sentry-server";

/**
 * Next.js instrumentation hook. Sentry is initialized only when a DSN is
 * present; otherwise every Sentry call is a no-op and the app behaves exactly
 * as it did before the SDK was added.
 */
export async function register(): Promise<void> {
  const runtime = process.env.NEXT_RUNTIME === "edge" ? "edge" : "nodejs";
  initSentryServer(runtime);
}

/**
 * Reports server-side request errors (Server Components, Route Handlers, Server
 * Actions) to Sentry. The SDK scrubs cookies, headers, bodies and user identity
 * before sending.
 */
export const onRequestError = captureRequestError;
