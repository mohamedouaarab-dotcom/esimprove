# Cloudflare assessment and migration plan

Status: **assessment only — nothing was changed.** No nameserver, DNS record,
TLS, proxy, or Cloudflare account setting was modified. This document records
the current production DNS/hosting shape, what Cloudflare would add, what must
not break, and a reversible migration plan to execute only after explicit
approval.

Observed on 2026-12-02 with read-only DNS and HTTP queries (Google Public DNS,
Verisign RDAP, and `curl` against `https://esimprove.com`).

---

## 1. Current state (verified)

### Registrar and authoritative DNS

| Item | Observed value |
| --- | --- |
| Registrar | Hostinger operations, UAB (RDAP `3172025721_DOMAIN_COM-VRSN`) |
| Domain status | `clientTransferProhibited` |
| Registered / expires | 2026-11-22 / 2027-11-22 |
| Nameservers | `solar.dns-parking.com`, `lunar.dns-parking.com` |
| SOA primary / responsible | `lunar.dns-parking.com` / `dns.hostinger.com` |
| DNSSEC (DS) | none published |
| CAA | none published |

The zone is served by Hostinger's shared parking DNS, not by Netlify DNS.

### Records in use

| Name | Type | Value | Purpose |
| --- | --- | --- | --- |
| `esimprove.com` | A | `75.2.60.5` | Netlify apex load balancer |
| `www.esimprove.com` | CNAME | `esimprove.netlify.app` | Netlify site |
| `esimprove.com` | TXT | `google-site-verification=…` | Search Console |
| `esimprove.com` | AAAA / MX | none | — |

`http://esimprove.com` returns `301` to `https://esimprove.com/`. HTTPS is served
through Netlify and sends
`Strict-Transport-Security: max-age=31536000; includeSubDomains`.

### Application-level facts that constrain any CDN/DNS change

- HTML responses carry a **per-request CSP nonce** generated in `proxy.ts` and
  emitted by `lib/security-headers.ts`. The nonce in the header must match the
  nonce in the HTML body. Caching HTML at an edge would replay one nonce to many
  visitors and weaken the policy.
- `/.well-known/apple-developer-merchantid-domain-association` must be served as
  the exact 228-byte file with `200`, no redirect, and no body transformation.
  Apple re-fetches it when validating the Apple Pay domain.
- `/checkout` and the localized checkout send
  `Permissions-Policy: payment=(self "https://cdn.whop.com")`; the Whop embedded
  form is an iframe from `cdn.whop.com` and calls `sandbox-api.whop.com`.
- Payment and provider callbacks arrive as unauthenticated-looking `POST`s and
  are authenticated **in the app** by signature/HMAC:
  `/api/webhooks/whop`, eSIM Access, Resend, and crypto callbacks.
- Netlify Functions/Edge handle checkout, webhooks and database access; Neon
  PostgreSQL is reached outbound and is unaffected by inbound DNS.

---

## 2. What Cloudflare would add

| Area | Benefit | Relevance here |
| --- | --- | --- |
| Authoritative DNS | Fast anycast resolution, one-click DNSSEC, CAA, API/audit log | Safe, low-risk improvement over parking DNS |
| CDN | Edge caching of immutable assets, HTTP/3, Brotli | Netlify already caches `/_next/static`; marginal gain, double-CDN risk |
| WAF | Managed OWASP rules, custom rules, IP/geo rules | Useful for `/admin`, `/api`, and login endpoints |
| DDoS | Always-on L3–L7 mitigation | Useful; Netlify also provides some |
| Bot management | Bot Fight Mode / verified bots | **Must be scoped** — can challenge Apple and provider callbacks |
| TLS | Universal SSL, TLS 1.3, HSTS, min TLS version | Netlify already terminates TLS; proxying adds a second hop |
| Rate limiting | Edge throttling before Functions run | Complements the app's DB-backed limiter |
| Analytics | Request/bot/threat analytics | Operational visibility |

Cloudflare does **not** replace Netlify, Neon, Whop or eSIM Access, and this
plan does not propose doing so.

---

## 3. Compatibility findings

### 3.1 Apple Pay domain association — compatible with care

- Cloudflare does not rewrite response bodies by default, so the file survives a
  proxied request.
- **Must disable for this path:** Rocket Loader, Email Address Obfuscation, any
  HTML/body transformation, and "Bot Fight Mode" challenges. Apple's validator
  fetches the file server-to-server; a `403`/JS challenge fails validation.
- **Must not cache** `/.well-known/*`; a stale or transformed copy breaks
  re-validation. Set a bypass cache rule and confirm `200`, `228` bytes,
  `application/octet-stream`, no redirect after any change.
- "Always Use HTTPS" is harmless here because the file is only fetched over
  HTTPS, but a redirect on that path would be fatal — keep redirects scoped away
  from `/.well-known/*`.

### 3.2 Whop embedded checkout — compatible

- The top-level page and the `cdn.whop.com` iframe are separate origins; Cloudflare
  proxying `esimprove.com` does not change the iframe's origin or CSP.
- Keep `frame-src https://cdn.whop.com`, `connect-src https://sandbox-api.whop.com`
  (or the production Whop API host) exactly as today; Cloudflare does not alter CSP.
- Do **not** enable HTML caching on `/checkout*`; the nonce-bearing document and
  the payment permissions header must be generated per request.

### 3.3 Webhooks — compatible only with explicit bypass

- `/api/webhooks/*` must never be challenged, rate-limited to zero, or cached.
- Do not IP-allowlist Whop/eSIM Access/Resend: their source ranges are not a
  stable contract, and the app already verifies signatures. A WAF "skip" rule
  scoped to these paths is the correct control.
- Cloudflare's "Under Attack Mode" must not be enabled globally; it would break
  callbacks and checkout.

### 3.4 eSIM Access and other outbound integrations — unaffected

Outbound API calls originate from Netlify Functions; Cloudflare only affects
inbound traffic to the zone. No eSIM Access allowlist change is required.

### 3.5 TLS with Netlify origin — the main risk

Proxying (orange cloud) in front of Netlify creates a second TLS/CDN hop:

- Cloudflare must use **Full (strict)** so the Cloudflare→Netlify leg validates
  Netlify's certificate. "Flexible" causes redirect loops with Netlify's
  HTTPS redirect.
- Netlify's automatic Let's Encrypt issuance/renewal can be disturbed while the
  record is proxied. Issue/renew the Netlify certificate **before** enabling the
  proxy, and re-check renewal afterwards.
- Double caching (Cloudflare + Netlify) can serve stale HTML or duplicate
  compression. If proxying, cache only static assets and bypass HTML.

Because of this, the recommended first step is **Cloudflare as authoritative DNS
with records set to DNS-only (grey cloud)**, which captures DNS/DNSSEC/CAA
benefits without touching Netlify's TLS or CDN. Proxying is a separate, optional
phase.

---

## 4. Safe caching rules (only if the proxy is enabled)

Bypass cache (do not cache) for:

- `text/html` — all pages, because of the per-request CSP nonce.
- `/checkout*`, `/*/checkout*`, `/cart*`, `/account*`, `/admin*`, `/auth*`
- `/api/*` (including all webhooks)
- `/.well-known/*`
- Any response with `Set-Cookie` or `Cache-Control: no-store/private`.

Cache (edge, long TTL, immutable) for:

- `/_next/static/*`
- `/fonts/*`, `/images/*` and other content-hashed static assets.

Also disable for the whole zone: Rocket Loader, Email Obfuscation, Auto Minify,
Mirage, and any feature that rewrites HTML. Leave Brotli and HTTP/3 on.

---

## 5. DNS requirements for a Cloudflare zone

Recreate exactly, then verify before switching nameservers:

1. `A @ → 75.2.60.5` (DNS-only unless the proxy phase is approved).
2. `CNAME www → esimprove.netlify.app` (DNS-only unless proxied).
3. `TXT @ → google-site-verification=…` (preserve the exact value).
4. No `AAAA` and no `MX` today — do not invent them.
5. Optional hardening:
   - **CAA**: `0 issue "letsencrypt.org"` (Netlify). If proxying, also allow the
     Cloudflare Universal SSL CA(s) shown in the dashboard.
   - **DNSSEC**: enable in Cloudflare, then add the DS record at Hostinger. Only
     do this after the zone resolves correctly; a wrong DS breaks the domain.
6. Lower TTLs to 300s at least 24h before the nameserver switch.
7. Email: there is no MX/SPF/DKIM/DMARC on the apex today. Resend sending is
   configured elsewhere; if the domain is used as a Resend sender, add the
   Resend SPF/DKIM records in the same migration and verify deliverability.

---

## 6. Migration plan (reversible, approval-gated)

**Phase 0 — prepare (no user impact)**
1. Export the current Hostinger zone (records above).
2. Create a Cloudflare account/zone, add `esimprove.com`.
3. Recreate records; keep everything **DNS-only**.
4. Verify with `dig`/`nslookup` against the assigned Cloudflare nameservers.
5. Lower TTLs at Hostinger to 300s; wait ≥ 24h.

**Phase 1 — DNS cutover (low risk)**
6. Change nameservers at Hostinger to the two Cloudflare nameservers.
7. Watch resolution, then confirm: apex `200`, `www` `200`, HTTP→HTTPS `301`,
   Apple Pay file `200`/228 bytes/no redirect, `/checkout` headers intact.
8. Keep Hostinger's old nameservers recorded for rollback.

**Phase 2 — optional proxy (only if WAF/CDN is wanted)**
9. Confirm the Netlify certificate is valid and auto-renewing.
10. Set SSL/TLS to **Full (strict)**; enable HSTS only if not already duplicated.
11. Enable the proxy on `@` and `www`.
12. Add cache rules from §4 and WAF skip rules for `/.well-known/*` and
    `/api/webhooks/*`; disable Rocket Loader/Email Obfuscation.
13. Re-test: Apple Pay file, `/checkout` + Whop iframe, card and crypto checkout
    (sandbox), webhook delivery, admin login, CSP header/body nonce match.

**Rollback**
- Phase 1: restore `solar.dns-parking.com` / `lunar.dns-parking.com` at Hostinger.
- Phase 2: set records back to DNS-only (grey cloud), then roll back Phase 1.

---

## 7. Cost

| Plan | Price | What matters here |
| --- | --- | --- |
| Free | $0 | Unlimited DNS, CDN, DDoS, Universal SSL, basic WAF, Bot Fight Mode; limited custom rules and rate limiting |
| Pro | ~$20/mo per zone | More WAF/cache rules, better analytics, image optimization |
| Business | ~$200/mo per zone | Advanced WAF, custom TLS, prioritized support |

No plan was purchased or upgraded. For this site the **Free** plan is sufficient
for DNS/DNSSEC/CAA and basic protection; Pro is only justified if custom WAF and
rate-limit rules become necessary.

---

## 8. Recommendation

1. Do **not** change nameservers or records now.
2. If DNS hardening is wanted, adopt Cloudflare as **DNS-only** first (Phase 1).
3. Treat proxying (Phase 2) as a separate change with its own test pass, because
   it is the only part that can break Netlify TLS, Apple Pay validation, webhook
   delivery, or CSP nonce behaviour.
4. Before any change, snapshot the Apple Pay file hash and the `/checkout`
   `Permissions-Policy` header so regressions are caught immediately.

Apple Pay file reference hash (current build):
`5D3B5ECEE0A3778D40F056BF81BB80DBD36F47E83435A5B41B963F5D414DEF4C`.
