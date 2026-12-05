/**
 * PostHog configuration. This module is safe to import on the server and in the
 * browser; it never reads a secret and never initializes the SDK.
 *
 * PostHog's project API key is public by design (it can only ingest events), but
 * it is still supplied as `NEXT_PUBLIC_POSTHOG_KEY` so Next.js can inline it.
 * A missing key disables analytics completely.
 */

import type { EnvLike } from "./env";

export const DEFAULT_POSTHOG_HOST = "https://us.i.posthog.com";

/** Returns a normalized HTTPS origin, or null for an invalid/non-HTTPS value. */
export function normalizePostHogHost(raw: string | undefined | null): string | null {
  const value = raw?.trim();
  if (!value) return DEFAULT_POSTHOG_HOST;
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || !url.hostname) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export interface PostHogConfig {
  key: string;
  host: string;
  enabled: boolean;
}

export function postHogConfig(env: EnvLike = process.env): PostHogConfig {
  const key = env.NEXT_PUBLIC_POSTHOG_KEY?.trim() ?? "";
  const rawHost = env.NEXT_PUBLIC_POSTHOG_HOST?.trim();
  const host = normalizePostHogHost(rawHost);

  // An explicitly configured but invalid host fails closed instead of silently
  // sending data to a different region or an insecure endpoint.
  if (rawHost && !host) {
    return { key, host: "", enabled: false };
  }

  return {
    key,
    host: host ?? DEFAULT_POSTHOG_HOST,
    enabled: key.length > 0,
  };
}

/**
 * Origins the browser must be allowed to contact in `connect-src`. Only added
 * when a key is configured, so an unconfigured deployment keeps the exact CSP
 * it had before PostHog was introduced.
 */
export function postHogCspOrigins(env: EnvLike = process.env): string[] {
  const config = postHogConfig(env);
  return config.enabled && config.host ? [config.host] : [];
}
