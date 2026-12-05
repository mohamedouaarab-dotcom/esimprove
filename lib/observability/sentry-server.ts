import * as Sentry from "@sentry/nextjs";
import { buildSentryOptions, sentryDsn } from "./sentry-options";
import { SENTRY_TUNNEL_PATH } from "./sentry-tunnel";
import type { EnvLike } from "./env";

let initialized = false;

/**
 * Initializes Sentry for a server runtime. Safe to call more than once and safe
 * when no DSN is configured (the client is disabled and sends nothing).
 */
export function initSentryServer(
  runtime: "nodejs" | "edge" = "nodejs",
  env: EnvLike = process.env,
): void {
  if (initialized) return;
  initialized = true;

  const dsn = sentryDsn(env);
  const options = buildSentryOptions({
    dsn,
    environment: env.SENTRY_ENVIRONMENT || env.APP_ENV,
    release: env.SENTRY_RELEASE,
    tracesSampleRate: env.SENTRY_TRACES_SAMPLE_RATE,
  });

  if (!dsn) {
    // Still call init so the SDK is in a consistent disabled state. This is a
    // no-op transport-wise and keeps `Sentry.captureException` harmless.
    Sentry.init(options);
    return;
  }

  if (runtime === "nodejs") {
    // `serveTunnelIntegration` serves the same-origin tunnel that the browser
    // SDK uses, which avoids ad-blockers and an extra CSP host. The fixed path
    // matches `app/sentry-tunnel/route.ts`, the serverless fallback.
    Sentry.init({
      ...options,
      integrations: [Sentry.serveTunnelIntegration({ path: SENTRY_TUNNEL_PATH })],
    });
    return;
  }

  Sentry.init(options);
}
