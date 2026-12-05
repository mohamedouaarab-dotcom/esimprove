# Observability: Sentry and PostHog

Both integrations are **optional**. With no DSN/key configured the app behaves
exactly as before: Sentry is a disabled client and PostHog is never loaded. No
network request is made and no event is queued.

Nothing here changes hosting, payments, the database, or the existing
first-party analytics pipeline (`/api/track`, `/api/consent`, GA4).

---

## 1. Sentry (error + performance monitoring)

### Files

| File | Role |
| --- | --- |
| `instrumentation.ts` | Next.js hook: `register()` initializes the server SDK; `onRequestError` reports Server Component / Route Handler / Server Action errors |
| `instrumentation-client.ts` | Browser init, `/sentry-tunnel` envelope tunnel, router transition spans |
| `lib/observability/sentry-options.ts` | Shared options + PII scrubbing (pure, unit-tested) |
| `lib/observability/sentry-server.ts` | One-time server init; adds the managed tunnel integration on Node |
| `lib/observability/sentry-tunnel.ts` | Fixed same-origin tunnel path (`/sentry-tunnel`) |
| `app/sentry-tunnel/route.ts` | Serverless fallback that forwards browser envelopes |
| `next.config.ts` | `withSentryConfig` (source maps opt-in, silent build) |

### Behaviour

- **No DSN → disabled.** `enabled: Boolean(dsn)`, so an unconfigured deployment
  sends nothing.
- **Server runtimes:** `SENTRY_DSN` (Node and Edge).
- **Browser:** `NEXT_PUBLIC_SENTRY_DSN` (public identifier, not a secret). Set it
  to the **same DSN** as `SENTRY_DSN`: the tunnel forwards only envelopes for the
  server SDK's DSN, so a different browser DSN is rejected.
- **Performance:** `SENTRY_TRACES_SAMPLE_RATE` defaults to `0.1` in production and
  `0` elsewhere. Spans count against the Sentry quota, so keep it low.
- **Tunnel:** the browser posts envelopes to the fixed same-origin path
  `/sentry-tunnel`. On a Node server `serveTunnelIntegration({ path })` answers
  before the app/proxy; on serverless hosts `app/sentry-tunnel/route.ts` forwards
  them. This avoids ad-blockers and needs no extra CSP host (`connect-src 'self'`).
  With no DSN the route returns `404`.
- **Source maps:** uploaded only when `SENTRY_AUTH_TOKEN` is present. Without it
  the build still succeeds; stack traces are minified. If you enable upload, set
  all three of `SENTRY_ORG`, `SENTRY_PROJECT` and `SENTRY_AUTH_TOKEN`.

### Privacy

- `sendDefaultPii: false`.
- `beforeSend` / `beforeSendTransaction` remove:
  - request cookies, body (`data`), query string, and the full URL's query/fragment;
  - `Authorization`, `Cookie`, `Set-Cookie`, API-key, CSRF, consent-id and
    signature headers;
  - `REMOTE_ADDR`, `HTTP_COOKIE`, `HTTP_AUTHORIZATION`, `HTTP_X_API_KEY`;
  - the entire `user` object (no email, id or IP);
  - sensitive keys anywhere in `extra`, `contexts`, `tags` and breadcrumbs
    (password, secret, token, card, cvv, email, phone, address, consent,
    signature, credential, …).
- `beforeBreadcrumb` drops `console` and `ui.input` breadcrumbs entirely.

### Env vars

| Variable | Where to obtain |
| --- | --- |
| `SENTRY_DSN` | Sentry → Project Settings → Client Keys (DSN) |
| `NEXT_PUBLIC_SENTRY_DSN` | Same DSN (browser) |
| `SENTRY_ENVIRONMENT` / `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | `production`, `preview`, … |
| `SENTRY_TRACES_SAMPLE_RATE` / `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` | `0`–`1` |
| `SENTRY_RELEASE` | Optional git SHA |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | Build-time source-map upload only |

`NEXT_PUBLIC_SENTRY_DSN` and `NEXT_PUBLIC_SENTRY_TRACES_SAMPLE_RATE` are inlined
at build time; set them in the Netlify build environment before deploying.
`SENTRY_DSN` and the server sampling rate are read at runtime.

---

## 2. PostHog (product analytics)

### Files

| File | Role |
| --- | --- |
| `lib/observability/posthog-config.ts` | Key/host parsing, HTTPS-only, CSP origin list |
| `lib/observability/posthog-events.ts` | Event catalog, path→event mapping, payment mapping, property sanitiser, `before_send` scrub |
| `lib/observability/posthog-controller.ts` | Consent-gated lifecycle (no load before consent, opt-out/reset on withdrawal, queue while loading) |
| `lib/observability/posthog-client.ts` | Browser controller singleton + `capturePostHogEvent` |
| `components/analytics-tracker.tsx` | Applies consent, captures page/destination/plan/add-to-cart/payment-method events |
| `components/payment-outcome-tracker.tsx` | Captures the payment outcome from the server-rendered order status |
| `lib/observability/posthog-query.ts` | Server-only Query API client (personal key, timeout, aggregated rows) |
| `lib/observability/posthog-admin-analytics.ts` | Aggregate HogQL reports for `/admin/analytics` |
| `lib/security-headers.ts` | Adds the configured PostHog host to `connect-src` |

### Consent and privacy

- The SDK is **never loaded** before analytics consent. DNT/GPC blocks it.
- Init options: `autocapture: false`, `capture_pageview: false`,
  `capture_pageleave: false`, `disable_session_recording: true`,
  `disable_surveys: true`, `disable_external_dependency_loading: true`,
  `advanced_disable_flags: true`, `person_profiles: "identified_only"`,
  `respect_dnt: true`, `opt_out_capturing_by_default: true`.
- Withdrawal resets stored PostHog identity/session data and opts out.
- Property sanitiser drops sensitive keys (email, phone, card, token, …), strips
  URL query/fragment, caps strings at 200 chars and allows 20 properties.
- `before_send` removes `$ip`, `$set`, `$set_once` and URL queries.
- Also enable **"Discard client IP data"** in the PostHog project settings.
- No passwords, card data, order tokens or unnecessary PII are ever sent.

### Events

| Event | Trigger | Notes |
| --- | --- | --- |
| `$pageview` | Public page view | Manual; `capture_pageview` is off, so no duplicates |
| `destination_viewed` | `/destinations/*` | |
| `plan_viewed` | `/plans/*` | |
| `cart_item_added` | Submit of `[data-analytics-cart-add]` | quantity + plan id only |
| `checkout_started` | `/checkout` | generic path, no order data |
| `payment_method_selected` | `card` / `crypto` choice | method only |
| `payment_successful` | Order status `paid` | Only after the verified webhook sets `paid` |
| `payment_failed` | Order status `failed` | Only after a verified failure |

Payment events are emitted from `/checkout/success` using
`view.order.paymentStatus` (database). A provider return URL (`?status=success`)
cannot trigger them. A session-scoped dedupe key plus `$insert_id` prevents a
refresh or duplicate mount from double-counting.

### Admin reporting

`/admin/analytics` (admin-only) reads aggregate values from PostHog's Query API
on the server. The page offers 24-hour, 7-day, 30-day and 90-day ranges and
shows unique visitors, page views, trends, countries, traffic sources, top
pages, destinations, plans, cart/checkout/payment events and an event-
participation funnel. Queries return counts and public labels only; they never
select person properties, distinct ids, emails or IPs.

The funnel is unique-visitor participation per event, not a strict ordered
per-person funnel, and it only covers visitors who granted analytics consent.
Revenue and paid orders are shown separately from database order records with a
paid-like status and a verified `paidAt` timestamp. PostHog figures are never
fabricated: when the server credentials are missing or a query fails, the tab
shows an explicit unavailable state.

### Env vars

| Variable | Where to obtain |
| --- | --- |
| `NEXT_PUBLIC_POSTHOG_KEY` | PostHog → Project Settings → Project API Key (`phc_…`) |
| `NEXT_PUBLIC_POSTHOG_HOST` | Ingestion host for the project region (`https://us.i.posthog.com` or `https://eu.i.posthog.com`) |
| `POSTHOG_PERSONAL_API_KEY` | PostHog → Settings → Personal API keys (`query:read`); server only |
| `POSTHOG_PROJECT_ID` | PostHog → Project Settings → Project ID (numeric) |
| `POSTHOG_API_HOST` | Optional self-hosted Query API origin; otherwise derived from the ingestion host |

The project key is public by design (ingest-only). Never put a personal API key
or project secret in a `NEXT_PUBLIC_*` variable.

Because both `NEXT_PUBLIC_*` values are inlined at **build** time, set them in
the Netlify build environment before deploying; changing them later requires a
rebuild. If they are absent at build time, PostHog stays disabled and the CSP
keeps its original `connect-src`. The server-only query values are read at
runtime and are not part of the client bundle.

---

## 3. Cost notes

| Service | Free tier | Paid trigger |
| --- | --- | --- |
| Sentry | Free Developer plan includes a small monthly error and span allowance (check current limits) | More errors/spans or seats |
| PostHog | Generous free monthly event allowance (check current plan) | Events above the allowance |

Both stay at $0 while the key/DSN is empty. Sampling and the explicit event list
keep volume low. No plan was activated or upgraded.

---

## 4. Tests

- `tests/observability-sentry.test.ts` — disabled without DSN, sampling, scrubbing.
- `tests/observability-posthog.test.ts` — config/CSP, event mapping, privacy,
  consent gating, no-op without key, queueing, withdrawal.
- `tests/observability-payment-tracking.test.ts` — outcome derives from the DB
  status, not the return URL; dedupe and consent-readiness wiring.

All use mocks; no real Sentry or PostHog request is made.
