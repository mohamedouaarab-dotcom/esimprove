import * as Sentry from "@sentry/nextjs";
import { buildSentryOptions, sentryTracesSampleRate } from "./lib/observability/sentry-options";
import { SENTRY_TUNNEL_PATH } from "./lib/observability/sentry-tunnel";

/**
 * Browser-side Sentry initialization.
 *
 * `NEXT_PUBLIC_*` values are read statically so Next.js can inline them into the
 * client bundle. Without a DSN the SDK is disabled and no network request is
 * made. Envelopes go to a fixed same-origin path (`/sentry-tunnel`) served by
 * `serveTunnelIntegration()` on a Node server and by
 * `app/sentry-tunnel/route.ts` on serverless hosts. No extra CSP connect-src
 * host is needed, and ad-blockers are less likely to drop events.
 */
const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() || undefined;
const environment =
  process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() ||
  process.env.NODE_ENV?.trim() ||
  "production";

Sentry.init({
  ...buildSentryOptions({
    dsn,
    environment,
    tracesSampleRate: sentryTracesSampleRate(
      process.env.NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE,
      environment,
    ),
  }),
  tunnel: dsn ? SENTRY_TUNNEL_PATH : undefined,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;
