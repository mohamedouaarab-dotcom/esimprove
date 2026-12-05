import { POST as sentryTunnelPost } from "@sentry/nextjs/tunnel";
import { sentryDsn } from "@/lib/observability/sentry-options";

/**
 * Sentry envelope tunnel (browser → same origin → Sentry).
 *
 * The browser SDK posts to `/sentry-tunnel` (see `instrumentation-client.ts`).
 * On a long-lived Node server `serveTunnelIntegration()` answers the request
 * before it reaches the app; on serverless hosts (Netlify) this route handler
 * forwards it instead. Sentry's handler forwards only envelopes for the
 * configured DSN and does not forward request headers such as cookies.
 *
 * With no DSN configured Sentry is disabled, so the route returns 404 instead of
 * asking the SDK to forward to a tunnel that was never set up.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  if (!sentryDsn()) return new Response(null, { status: 404 });
  return sentryTunnelPost(request);
}
