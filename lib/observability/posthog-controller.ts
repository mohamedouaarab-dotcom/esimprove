import { isTrackablePostHogEvent, sanitizePostHogProperties } from "./posthog-events";

/**
 * Minimal structural interface so the controller can be unit-tested without
 * loading the real PostHog bundle.
 */
export interface PostHogClientLike {
  capture(event: string, properties?: Record<string, unknown>): unknown;
  opt_in_capturing(options?: { captureEventName?: string | false }): void;
  opt_out_capturing(): void;
  reset(options?: boolean | Record<string, unknown>): void;
  has_opted_out_capturing?(): boolean;
}

export interface PostHogControllerOptions {
  /** False when no project key is configured. */
  enabled: boolean;
  /** DNT/GPC check, evaluated again on every event. */
  privacyBlocked: () => boolean;
  /** Loads the SDK. Must resolve to null when it cannot be loaded. */
  load: () => Promise<PostHogClientLike | null>;
}

export interface PostHogController {
  setConsent(granted: boolean): Promise<void>;
  capture(event: string, properties?: Record<string, unknown>): boolean;
  shutdown(): void;
}

/**
 * Consent-gated PostHog lifecycle.
 *
 * - No SDK is loaded until analytics consent is granted.
 * - A later withdrawal resets stored PostHog data and opts out.
 * - `capture` never initializes the SDK, so a stray call before consent is a
 *   no-op rather than a request.
 */
export function createPostHogController(
  options: PostHogControllerOptions,
): PostHogController {
  let client: PostHogClientLike | null = null;
  let loading: Promise<PostHogClientLike | null> | null = null;
  let consentGranted = false;
  let disabled = false;
  const pending: Array<{ event: string; properties: Record<string, unknown> }> = [];

  function flushPending(): void {
    if (!client || pending.length === 0) return;
    const queued = pending.splice(0, pending.length);
    for (const item of queued) {
      try {
        client.capture(item.event, sanitizePostHogProperties(item.properties));
      } catch {
        // Drop a failed queued event; analytics must not break the page.
      }
    }
  }

  async function ensureClient(): Promise<PostHogClientLike | null> {
    if (disabled || !options.enabled) return null;
    if (client) return client;
    if (loading) return loading;

    loading = options
      .load()
      .then((loaded) => {
        if (!loaded) {
          disabled = true;
          return null;
        }
        client = loaded;
        return loaded;
      })
      .catch(() => {
        // Analytics must never break the page. Do not retry on every event.
        disabled = true;
        return null;
      })
      .finally(() => {
        loading = null;
      });

    return loading;
  }

  async function setConsent(granted: boolean): Promise<void> {
    consentGranted = granted === true;

    if (!consentGranted) {
      pending.length = 0;
      if (client) {
        try {
          // Remove the distinct id, session id and any person properties that
          // were stored while consent was granted.
          client.reset(true);
          client.opt_out_capturing();
        } catch {
          // Ignore storage/consent errors; capture is already gated by the
          // `consentGranted` flag below.
        }
      }
      return;
    }

    if (options.privacyBlocked()) return;
    const loaded = await ensureClient();
    if (!loaded || !consentGranted || options.privacyBlocked()) {
      pending.length = 0;
      return;
    }

    try {
      loaded.opt_in_capturing({ captureEventName: false });
      flushPending();
    } catch {
      // The SDK is optional; a failed opt-in must not break navigation.
    }
  }

  function capture(event: string, properties?: Record<string, unknown>): boolean {
    if (!consentGranted || options.privacyBlocked()) return false;
    if (!isTrackablePostHogEvent(event)) return false;

    if (!client) {
      if (!options.enabled || disabled) return false;
      // The SDK is still loading. Queue the first few events so the page view
      // that triggered consent is not lost; flush after opt-in.
      pending.push({ event, properties: properties ?? {} });
      if (pending.length > 20) pending.shift();
      return true;
    }

    try {
      if (client.has_opted_out_capturing?.() === true) return false;
      client.capture(event, sanitizePostHogProperties(properties));
      return true;
    } catch {
      return false;
    }
  }

  function shutdown(): void {
    consentGranted = false;
    pending.length = 0;
    if (!client) return;
    try {
      client.opt_out_capturing();
    } catch {
      // Best effort only.
    }
  }

  return { setConsent, capture, shutdown };
}
