/**
 * The same-origin path that receives browser Sentry envelopes.
 *
 * It is a fixed path (not the DSN-derived hash) so a Next.js route handler can
 * serve it on serverless hosts such as Netlify, where the managed Node tunnel
 * interception may not run. On a long-lived Node server the SDK intercepts the
 * same path before the app, so the route is a fallback rather than a duplicate.
 */
export const SENTRY_TUNNEL_PATH = "/sentry-tunnel";
