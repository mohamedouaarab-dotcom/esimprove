"use client";

import { browserPrivacySignalsBlockAnalytics } from "@/lib/privacy-signals";
import { postHogConfig } from "./posthog-config";
import type { EnvLike } from "./env";
import {
  createPostHogController,
  type PostHogClientLike,
} from "./posthog-controller";
import { scrubPostHogEvent } from "./posthog-events";

type PostHogSdk = PostHogClientLike & {
  init(key: string, config?: Record<string, unknown>): unknown;
};

function clientEnv(): EnvLike {
  // Static property access is required for Next.js to inline NEXT_PUBLIC_*
  // values into the browser bundle.
  return {
    NEXT_PUBLIC_POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY,
    NEXT_PUBLIC_POSTHOG_HOST: process.env.NEXT_PUBLIC_POSTHOG_HOST,
  };
}

function uiHostFor(apiHost: string): string | undefined {
  if (apiHost.includes("eu.i.posthog.com")) return "https://eu.posthog.com";
  if (apiHost.includes("us.i.posthog.com")) return "https://us.posthog.com";
  return undefined;
}

let controller: ReturnType<typeof createPostHogController> | null = null;

function getController(): ReturnType<typeof createPostHogController> {
  if (controller) return controller;
  const config = postHogConfig(clientEnv());

  controller = createPostHogController({
    enabled: config.enabled,
    privacyBlocked: () => browserPrivacySignalsBlockAnalytics(),
    load: async () => {
      if (!config.enabled || !config.host) return null;
      const sdkModule = await import("posthog-js");
      const sdk = (sdkModule.default ?? sdkModule) as unknown as PostHogSdk;

      sdk.init(config.key, {
        api_host: config.host,
        ui_host: uiHostFor(config.host),
        // No autocapture, session replay, surveys, feature flags or external
        // dependency loading: only the explicit events below are sent.
        autocapture: false,
        capture_pageview: false,
        capture_pageleave: false,
        disable_session_recording: true,
        disable_surveys: true,
        disable_external_dependency_loading: true,
        advanced_disable_flags: true,
        person_profiles: "identified_only",
        persistence: "localStorage",
        cross_subdomain_cookie: false,
        secure_cookie: true,
        save_campaign_params: false,
        respect_dnt: true,
        // Start opted out; `setConsent(true)` opts in after the consent check.
        opt_out_capturing_by_default: true,
        property_denylist: [
          "email",
          "name",
          "phone",
          "address",
          "password",
          "card",
          "cvv",
          "cvc",
          "token",
        ],
        before_send: scrubPostHogEvent,
      });

      return sdk;
    },
  });

  return controller;
}

/**
 * Fired after the controller has applied a granted consent and loaded the SDK.
 * Components that mounted before the consent effect (for example the payment
 * outcome tracker inside the page tree) can listen for it and retry once.
 */
export const POSTHOG_READY_EVENT = "es:posthog-ready";

/**
 * Applies the current analytics-consent decision. Passing `false` also clears
 * PostHog's stored identity/session data and opts out.
 */
export function setPostHogConsent(granted: boolean): void {
  void getController()
    .setConsent(granted)
    .then(() => {
      if (granted && typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(POSTHOG_READY_EVENT));
      }
    })
    .catch(() => {
      // Consent application never throws, but analytics must not break the page.
    });
}

/**
 * Captures a whitelisted event. Returns false when consent has not been granted,
 * PostHog is unconfigured, DNT/GPC is set, or the event name is not allowed.
 */
export function capturePostHogEvent(
  event: string,
  properties?: Record<string, unknown>,
): boolean {
  return getController().capture(event, properties);
}

export function isPostHogConfigured(): boolean {
  return postHogConfig(clientEnv()).enabled;
}
