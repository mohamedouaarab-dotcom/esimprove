import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  buildSentryOptions,
  scrubSentryBreadcrumb,
  scrubSentryEvent,
  sentryDsn,
  sentryEnvironmentName,
  sentryTracesSampleRate,
  stripQueryAndFragment,
} from "@/lib/observability/sentry-options";
import { SENTRY_TUNNEL_PATH } from "@/lib/observability/sentry-tunnel";

type SentryEvent = Parameters<typeof scrubSentryEvent>[0];

describe("Sentry configuration", () => {
  it("is disabled when no DSN is configured", () => {
    const options = buildSentryOptions({ dsn: undefined, environment: "test" });
    expect(options.enabled).toBe(false);
    expect(options.dsn).toBeUndefined();
    expect(options.sendDefaultPii).toBe(false);
    expect(options.tracesSampleRate).toBe(0);
  });

  it("is enabled and samples performance when a DSN is configured", () => {
    const options = buildSentryOptions({
      dsn: "https://public@o1.ingest.sentry.io/42",
      environment: "production",
      tracesSampleRate: "0.25",
    });
    expect(options.enabled).toBe(true);
    expect(options.environment).toBe("production");
    expect(options.tracesSampleRate).toBe(0.25);
  });

  it("clamps the sample rate and defaults production to 0.1", () => {
    expect(sentryTracesSampleRate(2, "production")).toBe(1);
    expect(sentryTracesSampleRate(-1, "production")).toBe(0);
    expect(sentryTracesSampleRate("not-a-number", "production")).toBe(0.1);
    expect(sentryTracesSampleRate(undefined, "staging")).toBe(0);
  });

  it("prefers the server DSN and falls back to the public one", () => {
    expect(
      sentryDsn({
        SENTRY_DSN: "https://server@example.com/1",
        NEXT_PUBLIC_SENTRY_DSN: "https://browser@example.com/2",
      }),
    ).toBe("https://server@example.com/1");
    expect(
      sentryDsn({ NEXT_PUBLIC_SENTRY_DSN: "https://browser@example.com/2" }),
    ).toBe("https://browser@example.com/2");
    expect(sentryDsn({})).toBeUndefined();
  });

  it("derives a non-secret environment name", () => {
    expect(sentryEnvironmentName({ SENTRY_ENVIRONMENT: "production" })).toBe(
      "production",
    );
    expect(sentryEnvironmentName({ APP_ENV: "staging" })).toBe("staging");
    expect(sentryEnvironmentName({})).toBe("local");
  });

  it("uses one fixed same-origin tunnel path with a serverless fallback route", () => {
    expect(SENTRY_TUNNEL_PATH).toBe("/sentry-tunnel");
    const route = path.join(process.cwd(), "app", "sentry-tunnel", "route.ts");
    expect(existsSync(route)).toBe(true);
    const source = readFileSync(route, "utf8");
    expect(source).toContain('from "@sentry/nextjs/tunnel"');
    // No DSN: return 404 instead of a 500 "Tunnel not configured".
    expect(source).toContain("if (!sentryDsn()) return new Response(null, { status: 404 })");
  });
});

describe("Sentry privacy scrubbing", () => {
  it("strips query strings and fragments", () => {
    expect(stripQueryAndFragment("https://example.com/checkout?token=abc#top")).toBe(
      "https://example.com/checkout",
    );
    expect(stripQueryAndFragment("/plans/france?x=1")).toBe("/plans/france");
  });

  it("removes cookies, auth headers, request bodies, user identity and sensitive fields", () => {
    const event = {
      request: {
        url: "https://example.com/checkout?token=secret#pay",
        headers: {
          Cookie: "session=abc",
          Authorization: "Bearer abc",
          "X-Es-Consent-Id": "consent-id",
          Accept: "text/html",
        },
        cookies: { session: "abc" },
        data: { card: "4111111111111111" },
        query_string: "token=secret",
        env: { REMOTE_ADDR: "203.0.113.9", HTTP_COOKIE: "session=abc", SERVER_NAME: "web" },
      },
      user: { id: "user_1", email: "customer@example.com", ip_address: "203.0.113.9" },
      extra: { email: "customer@example.com", nested: { card: "4111", safe: "ok" } },
      contexts: { profile: { email: "customer@example.com" } },
      tags: { email: "customer@example.com", route: "/checkout" },
      breadcrumbs: [
        { category: "console", message: "card 4111" },
        {
          category: "navigation",
          data: {
            from: "https://example.com/a?token=1",
            to: "https://example.com/b#frag",
            email: "customer@example.com",
          },
        },
      ],
      transaction: "/checkout?token=secret",
    } as unknown as SentryEvent;

    const scrubbed = scrubSentryEvent(event);

    expect(scrubbed.request?.url).toBe("https://example.com/checkout");
    expect(scrubbed.request?.cookies).toBeUndefined();
    expect(scrubbed.request?.data).toBeUndefined();
    expect(scrubbed.request?.query_string).toBeUndefined();
    expect(scrubbed.request?.headers?.Cookie).toBeUndefined();
    expect(scrubbed.request?.headers?.Authorization).toBeUndefined();
    expect(scrubbed.request?.headers?.["X-Es-Consent-Id"]).toBeUndefined();
    expect(scrubbed.request?.headers?.Accept).toBe("text/html");
    expect(scrubbed.request?.env?.REMOTE_ADDR).toBeUndefined();
    expect(scrubbed.request?.env?.HTTP_COOKIE).toBeUndefined();
    expect(scrubbed.request?.env?.SERVER_NAME).toBe("web");
    expect(scrubbed.user).toBeUndefined();
    expect(scrubbed.extra?.email).toBe("[Filtered]");
    expect((scrubbed.extra?.nested as Record<string, unknown>).card).toBe("[Filtered]");
    expect((scrubbed.extra?.nested as Record<string, unknown>).safe).toBe("ok");
    expect((scrubbed.contexts?.profile as Record<string, unknown>).email).toBe("[Filtered]");
    expect(scrubbed.tags?.email).toBe("[Filtered]");
    expect(scrubbed.tags?.route).toBe("/checkout");
    expect(scrubbed.transaction).toBe("/checkout");
    expect(scrubbed.breadcrumbs).toHaveLength(1);
    const navigation = scrubbed.breadcrumbs?.[0];
    expect(navigation?.category).toBe("navigation");
    expect(navigation?.data?.from).toBe("https://example.com/a");
    expect(navigation?.data?.to).toBe("https://example.com/b");
    expect(navigation?.data?.email).toBe("[Filtered]");
  });

  it("drops console and input breadcrumbs entirely", () => {
    expect(scrubSentryBreadcrumb({ category: "console", message: "hello" })).toBeNull();
    expect(scrubSentryBreadcrumb({ category: "ui.input", message: "typed" })).toBeNull();
    expect(scrubSentryBreadcrumb({ category: "navigation", message: "moved" })).not.toBeNull();
  });
});
