import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";
import { SUPERSEDED_GUIDES } from "./lib/editorial/index";
import { CHECKOUT_PAYMENT_PERMISSIONS_POLICY } from "./lib/security-headers";

// HSTS is emitted only for a production build; preview and local HTTP must not
// pin HSTS in a browser.
const isProductionBuild = (process.env.APP_ENV ?? "").trim().toLowerCase() === "production";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: {
    "/**": ["./db/migrations/**/*"],
  },
  async rewrites() {
    // Apple Pay domain verification (content from APPLE_PAY_DOMAIN_ASSOCIATION).
    return [
      {
        source: "/.well-known/apple-developer-merchantid-domain-association",
        destination: "/api/apple-pay-domain-association",
      },
    ];
  },
  async redirects() {
    // Guides whose content moved into a fuller blog article (permanent).
    return Object.entries(SUPERSEDED_GUIDES).flatMap(([oldSlug, newSlug]) => [
      { source: `/guides/${oldSlug}`, destination: `/blog/${newSlug}`, permanent: true },
      {
        source: `/:locale(fr|es|ar)/guides/${oldSlug}`,
        destination: `/:locale/blog/${newSlug}`,
        permanent: true,
      },
    ]);
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=()",
          },
          // The Content-Security-Policy is emitted per request by proxy.ts so
          // that it can contain a fresh nonce. Do not add a second static CSP
          // here: browsers intersect multiple policies, and a duplicate would
          // block nonced scripts.
          { key: "X-DNS-Prefetch-Control", value: "off" },
          ...(isProductionBuild
            ? [
                {
                  key: "Strict-Transport-Security",
                  value: "max-age=31536000; includeSubDomains",
                },
              ]
            : []),
        ],
      },
      // The card payment step embeds Whop's form, which initializes through the
      // browser Payment Request API (Apple Pay / Google Pay). The payment page is
      // reached from /checkout by `redirect()` inside a server action, which is a
      // CLIENT-side navigation: no new document is fetched, so the customer keeps
      // the permissions of the page they started on. Granting the permission only
      // on /checkout/pay would leave the embedded form blocked on first load
      // (same reasoning as `whopElementsFor()` in proxy.ts, which already covers
      // the whole funnel for the CSP). Last matching rule wins.
      ...[
        "/checkout",
        "/:locale(fr|es|ar)/checkout",
        "/checkout/pay/:path*",
        "/:locale(fr|es|ar)/checkout/pay/:path*",
      ].map((source) => ({
        source,
        headers: [
          {
            key: "Permissions-Policy",
            value: CHECKOUT_PAYMENT_PERMISSIONS_POLICY,
          },
        ],
      })),
    ];
  },
};

export default withSentryConfig(nextConfig, {
  org: process.env.SENTRY_ORG?.trim() || undefined,
  project: process.env.SENTRY_PROJECT?.trim() || undefined,
  authToken: process.env.SENTRY_AUTH_TOKEN?.trim() || undefined,
  // Source-map upload is opt-in. Without an auth token the build must not fail
  // or print noisy warnings; errors still report with minified stacks.
  sourcemaps: {
    disable: !process.env.SENTRY_AUTH_TOKEN?.trim(),
  },
  silent: true,
  widenClientFileUpload: false,
});

