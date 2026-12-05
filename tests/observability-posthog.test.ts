import { describe, expect, it, vi } from "vitest";
import {
  normalizePostHogHost,
  postHogConfig,
  postHogCspOrigins,
} from "@/lib/observability/posthog-config";
import {
  isTrackablePostHogEvent,
  paymentOutcomeEvent,
  postHogEventsForPath,
  sanitizePostHogProperties,
  scrubPostHogEvent,
} from "@/lib/observability/posthog-events";
import {
  createPostHogController,
  type PostHogClientLike,
} from "@/lib/observability/posthog-controller";
import { buildContentSecurityPolicy } from "@/lib/security-headers";

function fakeClient(overrides: Partial<PostHogClientLike> = {}): PostHogClientLike & {
  capture: ReturnType<typeof vi.fn>;
  opt_in_capturing: ReturnType<typeof vi.fn>;
  opt_out_capturing: ReturnType<typeof vi.fn>;
  reset: ReturnType<typeof vi.fn>;
} {
  return {
    capture: vi.fn(),
    opt_in_capturing: vi.fn(),
    opt_out_capturing: vi.fn(),
    reset: vi.fn(),
    has_opted_out_capturing: () => false,
    ...overrides,
  } as PostHogClientLike & {
    capture: ReturnType<typeof vi.fn>;
    opt_in_capturing: ReturnType<typeof vi.fn>;
    opt_out_capturing: ReturnType<typeof vi.fn>;
    reset: ReturnType<typeof vi.fn>;
  };
}

describe("PostHog configuration", () => {
  it("is disabled without a project key", () => {
    const config = postHogConfig({});
    expect(config.enabled).toBe(false);
    expect(postHogCspOrigins({})).toEqual([]);
  });

  it("uses the default US host and normalizes custom HTTPS hosts", () => {
    expect(
      postHogConfig({
        NEXT_PUBLIC_POSTHOG_KEY: "phc_public",
      }),
    ).toMatchObject({ enabled: true, host: "https://us.i.posthog.com" });
    expect(normalizePostHogHost("https://eu.i.posthog.com/")).toBe("https://eu.i.posthog.com");
    expect(
      postHogConfig({
        NEXT_PUBLIC_POSTHOG_KEY: "phc_public",
        NEXT_PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
      }),
    ).toMatchObject({ enabled: true, host: "https://eu.i.posthog.com" });
  });

  it("fails closed for invalid or non-HTTPS hosts", () => {
    expect(normalizePostHogHost("http://us.i.posthog.com")).toBeNull();
    expect(normalizePostHogHost("not a url")).toBeNull();
    expect(
      postHogConfig({
        NEXT_PUBLIC_POSTHOG_KEY: "phc_public",
        NEXT_PUBLIC_POSTHOG_HOST: "http://insecure.example.com",
      }),
    ).toMatchObject({ enabled: false, host: "" });
  });

  it("only adds a CSP origin when a key is configured", () => {
    expect(
      postHogCspOrigins({
        NEXT_PUBLIC_POSTHOG_KEY: "phc_public",
        NEXT_PUBLIC_POSTHOG_HOST: "https://eu.i.posthog.com",
      }),
    ).toEqual(["https://eu.i.posthog.com"]);
  });

  it("adds the PostHog host to the content security policy only when configured", () => {
    const withoutKey = buildContentSecurityPolicy({ nonce: "abc" });
    expect(withoutKey).not.toContain("i.posthog.com");

    vi.stubEnv("NEXT_PUBLIC_POSTHOG_KEY", "phc_public");
    vi.stubEnv("NEXT_PUBLIC_POSTHOG_HOST", "https://eu.i.posthog.com");
    try {
      const withKey = buildContentSecurityPolicy({ nonce: "abc" });
      expect(withKey).toContain(
        "connect-src 'self' https://www.google-analytics.com https://*.google-analytics.com https://www.googletagmanager.com https://eu.i.posthog.com",
      );
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("PostHog event mapping", () => {
  it("maps public paths to page, destination and plan events", () => {
    expect(postHogEventsForPath("/")).toEqual(["$pageview"]);
    expect(postHogEventsForPath("/destinations/france")).toEqual([
      "$pageview",
      "destination_viewed",
    ]);
    expect(postHogEventsForPath("/plans/france-10gb")).toEqual(["$pageview", "plan_viewed"]);
  });

  it("only recognises the explicit event catalog", () => {
    expect(isTrackablePostHogEvent("$pageview")).toBe(true);
    expect(isTrackablePostHogEvent("payment_successful")).toBe(true);
    expect(isTrackablePostHogEvent("autocapture_click")).toBe(false);
  });

  it("maps only server-verified payment statuses to outcomes", () => {
    expect(paymentOutcomeEvent("paid")).toBe("payment_successful");
    expect(paymentOutcomeEvent("failed")).toBe("payment_failed");
    expect(paymentOutcomeEvent("pending")).toBeNull();
    expect(paymentOutcomeEvent("refunded")).toBeNull();
  });
});

describe("PostHog privacy rules", () => {
  it("keeps safe primitives and drops sensitive keys", () => {
    const properties = sanitizePostHogProperties({
      path: "/plans/france?token=secret",
      $current_url: "https://esimprove.com/checkout?order=1#pay",
      quantity: 2,
      active: true,
      empty: null,
      email: "customer@example.com",
      password: "hunter2",
      card: "4111",
      token: "secret",
      authorization: "Bearer x",
      nested: { a: 1 },
      "bad key": "x",
      huge: "x".repeat(500),
    });

    expect(properties).toEqual({
      path: "/plans/france",
      $current_url: "https://esimprove.com/checkout",
      quantity: 2,
      active: true,
      empty: null,
      huge: "x".repeat(200),
    });
  });

  it("strips person properties, IP and URL queries in before_send", () => {
    const event = {
      properties: {
        token: "phc_public",
        $ip: "203.0.113.9",
        $set: { email: "customer@example.com" },
        $set_once: { name: "Customer" },
        $current_url: "https://esimprove.com/plans/x?token=secret#pay",
        $referrer: "https://google.com/search?q=private",
      },
    };

    const scrubbed = scrubPostHogEvent(event);
    expect(scrubbed.properties?.token).toBe("phc_public");
    expect(scrubbed.properties?.$ip).toBeUndefined();
    expect(scrubbed.properties?.$set).toBeUndefined();
    expect(scrubbed.properties?.$set_once).toBeUndefined();
    expect(scrubbed.properties?.$current_url).toBe("https://esimprove.com/plans/x");
    expect(scrubbed.properties?.$referrer).toBe("https://google.com/search");
  });
});

describe("PostHog consent controller", () => {
  it("does not load the SDK without consent", async () => {
    const load = vi.fn(async () => fakeClient());
    const controller = createPostHogController({
      enabled: true,
      privacyBlocked: () => false,
      load,
    });

    expect(controller.capture("$pageview", { path: "/" })).toBe(false);
    await controller.setConsent(false);
    expect(load).not.toHaveBeenCalled();
    expect(controller.capture("$pageview", { path: "/" })).toBe(false);
  });

  it("does not load the SDK when DNT/GPC blocks analytics", async () => {
    const load = vi.fn(async () => fakeClient());
    const controller = createPostHogController({
      enabled: true,
      privacyBlocked: () => true,
      load,
    });

    await controller.setConsent(true);
    expect(load).not.toHaveBeenCalled();
    expect(controller.capture("$pageview", { path: "/" })).toBe(false);
  });

  it("does not load the SDK when no key is configured", async () => {
    const load = vi.fn(async () => fakeClient());
    const controller = createPostHogController({
      enabled: false,
      privacyBlocked: () => false,
      load,
    });

    await controller.setConsent(true);
    expect(load).not.toHaveBeenCalled();
  });

  it("opts in after consent and captures sanitized events once", async () => {
    const client = fakeClient();
    const load = vi.fn(async () => client);
    const controller = createPostHogController({
      enabled: true,
      privacyBlocked: () => false,
      load,
    });

    await controller.setConsent(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(client.opt_in_capturing).toHaveBeenCalledWith({ captureEventName: false });

    expect(
      controller.capture("$pageview", {
        path: "/plans/france",
        email: "customer@example.com",
      }),
    ).toBe(true);
    expect(client.capture).toHaveBeenCalledWith("$pageview", { path: "/plans/france" });

    expect(controller.capture("unknown_event", { path: "/" })).toBe(false);
  });

  it("queues the first events while the SDK loads", async () => {
    const client = fakeClient();
    let resolveLoad: ((value: PostHogClientLike) => void) | undefined;
    const load = vi.fn(
      () =>
        new Promise<PostHogClientLike>((resolve) => {
          resolveLoad = resolve;
        }),
    );
    const controller = createPostHogController({
      enabled: true,
      privacyBlocked: () => false,
      load,
    });

    const consent = controller.setConsent(true);
    expect(controller.capture("$pageview", { path: "/" })).toBe(true);
    expect(client.capture).not.toHaveBeenCalled();

    resolveLoad?.(client);
    await consent;

    expect(client.capture).toHaveBeenCalledWith("$pageview", { path: "/" });
  });

  it("withdraws consent, clears stored data and stops capturing", async () => {
    const client = fakeClient();
    const controller = createPostHogController({
      enabled: true,
      privacyBlocked: () => false,
      load: async () => client,
    });

    await controller.setConsent(true);
    expect(controller.capture("$pageview", { path: "/" })).toBe(true);

    await controller.setConsent(false);
    expect(client.reset).toHaveBeenCalledWith(true);
    expect(client.opt_out_capturing).toHaveBeenCalled();
    expect(controller.capture("$pageview", { path: "/" })).toBe(false);
  });

  it("never throws when the SDK fails to load", async () => {
    const controller = createPostHogController({
      enabled: true,
      privacyBlocked: () => false,
      load: async () => {
        throw new Error("network");
      },
    });

    await expect(controller.setConsent(true)).resolves.toBeUndefined();
    expect(controller.capture("$pageview", { path: "/" })).toBe(false);
  });
});
