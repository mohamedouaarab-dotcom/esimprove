# GEO/SEO Implementation — Consolidated Phase 0–6 Report
*Status: Local implementation complete and verified. Live production verified 2026-12-03. Awaiting release approval.*
*Last updated: 2026-12-03*

---

## Summary

All GEO and AI search visibility work (Phases 3–6) has been implemented locally. No code has been committed, pushed, deployed, or released. The changes are uncommitted on branch `feat/nodereal-crypto-checkout`.

**Verification results (Priority 5):**

| Check | Command | Result |
|---|---|---|
| TypeScript | `npx tsc --noEmit` | ✅ 0 errors |
| ESLint | `npx eslint . --ext .ts,.tsx` | ✅ 0 errors, 0 warnings (2 pre-existing warnings fixed) |
| Vitest targeted | 21 test files run individually | ✅ All pass |
| Vitest full suite | `npm test` | ✅ 695 passed, 0 skipped, 66/66 files, 822.05s (2026-12-03 rerun) |
| Production build | `npm run build` | ✅ Compiled in 32.7s; TypeScript 34.3s; 4 prerendered routes; every app route `ƒ` (dynamic) |

**Deployment verdict: CONDITIONAL GO.** The branch is technically deployable (all gates green, no new blocking defect), but deployment will **not** clear the 1,062 duplicate URLs and does not close five live SEO gaps. See [Live Production Verification](#live-production-verification-2026-12-03) below.

---

## Live Production Verification (2026-12-03)

### Scope and method

Every claim below was measured against the live site (`https://esimprove.com`) on 2026-12-03, with `C:\Users\hp\esimprove` as the source of truth for the local branch. The session was **read-only**: no commit, push, deploy, DNS change, production setting, production data or supplier purchase. Googlebot requests used a Googlebot user agent; rendered checks used a real browser; redirects were verified with `curl` (Node `fetch` follows redirects and misreports them).

### Verification gates

| Gate | Command | Result |
|---|---|---|
| Unit/integration tests | `npm test` | 695 passed / 695, 66 files, 822.05s |
| TypeScript | `npm run typecheck` | 0 errors |
| ESLint | `npm run lint` | 0 errors |
| Production build | `npm run build` | Compiled 32.7s; TypeScript 34.3s; build succeeded |

These gates cover the local branch only. They say nothing about the live build, which is older.

### 1. HTTP, canonical and hreflang

Representative URLs (Googlebot UA, initial HTML):

| URL | Status | Canonical | Robots | Title / H1 |
|---|---|---|---|---|
| `/plans/esim-nr-3-15` | 200 | self | index, follow | "Nauru 3GB 15Days eSIM — $9.23" / "Nauru 3GB 15Days" |
| `/plans/esim-nz-1-7` | 200 | self | index, follow | "New Zealand 1GB 7Days eSIM — $4.34" / "New Zealand 1GB 7Days" |
| `/plans/esim-gy-10-daily` | 200 | self | index, follow | "Guyana 10GB/Day eSIM — $44.16" / "Guyana 10GB/Day" |
| `/ar/plans/esim-gy-10-daily` | 200 | self | index, follow | Arabic title / **English H1** "Guyana 10GB/Day" |
| `/fr/plans/esim-ne-5-30` | 200 | self | index, follow | French title / **English H1** "Niger 5GB 30Days" |
| `/es/plans/esim-tc-3-15` | 200 | self | index, follow | Spanish title / **English H1** "Turks and Caicos Islands 3GB 15Days" |
| `/destinations/nauru` | 200 | self | index, follow | "Nauru eSIM — data plans from $5.62" / "Nauru eSIM plans" |
| `/ar/destinations/nauru` | 200 | self | index, follow | Arabic title / Arabic H1, then English sentence "eSIM data plans for Nauru." |
| `/fr/destinations/nauru` | 200 | self | index, follow | French title / "Plans eSIM pour Nauru" |
| `/fr/plans?destination=australia` | 200 | `https://esimprove.com/fr/plans` | index, follow | Filtered listing; canonical correctly collapses to the base listing |

Additional verified behaviour:

- `www.esimprove.com` and `http://esimprove.com` → **301** to `https://esimprove.com/`.
- `/en/...` mirrors return 200 with canonical to the English path.
- Trailing-slash URLs return 200 with canonical to the non-slash path.
- Query parameters canonicalise to the base path, **except** `/blog?page=2`, which self-canonicalises with the query.
- HTML responses are `Cache-Control: private,no-cache,no-store,max-age=0,must-revalidate`. Observed latencies 0.7–8s (sitemap ~5.1s, robots ~7.9s, destinations listing ~7.9s).

The canonical tag is in the initial `<head>` (byte ~1.8k), server-rendered, on English and localized pages alike. Every sampled page emits five `hreflang` alternates (`en`, `es`, `ar`, `fr`, `x-default`), each pointing at its own locale URL, and the tag set is identical across the four locales. The page body is streamed: `<main>` ships a 451-byte skeleton and the content arrives in hidden streamed containers later in the document. Text is present in the raw HTML, but non-rendering crawlers get a skeleton first.

### 2. Sitemap, robots and AI discovery

| Item | Measured |
|---|---|
| `sitemap.xml` `<loc>` count | **3,724**: 3,436 plans, 245 destinations, 9 regions, 7 guides, 12 blog, 15 static |
| `xhtml:link` alternates | **18,560** (5 per non-blog URL) |
| Localized duplicate surface advertised | 3,712 non-blog URLs × 3 locales = **11,136** |
| `lastmod` values | Only **2 distinct**: 3,712 URLs use request time and change on every request; 12 blog URLs use `2026-11-26T00:00:00.000Z` |
| Utility pages in sitemap | `/search` and `/privacy/request` are included (live), despite being utility pages |
| `robots.txt` | 200; explicit allow for Googlebot, Bingbot, OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, GPTBot, ClaudeBot, PerplexityBot, Google-Extended, CCBot and others; no WAF/bot challenge (host is Netlify) |
| AI bots against `/destinations/japan` | Googlebot, OAI-SearchBot, ChatGPT-User, Claude-SearchBot, PerplexityBot all **200** |
| `llms.txt` | 200, `text/markdown; charset=utf-8`, `X-Robots-Tag: noindex`, 11,745 bytes; says 3,435 plans / 244 countries vs sitemap 3,436 / 245 |
| `llms-full.txt` | 200, 75,455 bytes |
| `/indexnow-key.txt` | **404** — `INDEXNOW_KEY` not set in production |

### 3. Structured data (live build)

| Page type | JSON-LD present | Problems |
|---|---|---|
| All pages | `WebSite` with `name` only | No `Organization`, `url`, `@id`, `publisher`, `logo` or `sameAs` |
| Destination | `BreadcrumbList` + `Product`/`AggregateOffer` + `FAQPage` | `Product` has no `image`; `AggregateOffer` has no `url`, `availability` or `seller` |
| Plan | `BreadcrumbList` + `Product`/`Offer` | `Product` has no `image`; `seller` has only `name`; **no `FAQPage`** (the local branch adds it) |
| Region | none beyond root `WebSite` | No `BreadcrumbList` or `CollectionPage` |
| Guide | `Article` + `BreadcrumbList` | No `author`, `datePublished`, `dateModified` or `image`; localized copies hardcode `inLanguage: "en"` and keep an English description |
| Blog | `BlogPosting` + `FAQPage` + `BreadcrumbList` | Complete: author, dates, image, citations |
| All pages | `og:image` empty; `twitter:card` = `summary` | No raster brand asset exists for a default OG image |

The homepage has 13 visible `<details>` FAQ items but no `FAQPage` JSON-LD. Plan pages have no live FAQ section and no APN field.

### 4. Indexability and error handling

| URL | Status | Robots | Verdict |
|---|---|---|---|
| `/search`, `/es/search`, `/ar/search`, `/fr/search` | 200 | index, follow | ❌ indexable utility page; local fix not deployed |
| `/privacy/request` + localized | 200 | index, follow | ❌ indexable form page; local fix not deployed |
| `/guides/does-not-exist` | 200 | index, follow | ❌ soft 404, indexable |
| `/es/regions/does-not-exist` | 200 | index, follow | ❌ soft 404, indexable |
| `/es/guides/does-not-exist` | 200 | noindex | ⚠️ inconsistent with the English guide behaviour |
| `/destinations`, `/plans`, `/blog` + `does-not-exist` | 200 | noindex | ⚠️ soft 404 but at least excluded |
| Unknown static path | 404 | — | ✅ real 404 |

Valid/invalid matrix for the six route families (Googlebot UA, 2026-12-03):

| Route family | Valid sample | Invalid sample | Invalid result |
|---|---|---|---|
| Plan | `/plans/esim-jp-3-30` → 200, index | `/plans/does-not-exist` | 200 + not-found content, `noindex` |
| Destination | `/destinations/japan` → 200, index | `/destinations/does-not-exist` | 200, `noindex` |
| Blog | `/blog` and `/blog/[slug]` → 200, index | `/blog/does-not-exist` | 200, `noindex` |
| Region | `/regions/asia` → 200, index | `/es/regions/does-not-exist` | 200, **index, follow** ❌ |
| Guide | `/guides/[slug]` → 200, index | `/guides/does-not-exist` | 200, **index, follow** ❌; `/es/guides/does-not-exist` is `noindex` |
| Search / privacy | `/search`, `/privacy/request` → 200 | — | Both `index, follow` ❌ |

The root `app/loading.tsx` streaming boundary is the cause of the 200 soft 404s: the shell flushes before `notFound()` resolves.

### 5. Localization quality

| Signal | Evidence |
|---|---|
| Plan H1 | English on all sampled locales ("Guyana 10GB/Day", "Niger 5GB 30Days") |
| Destination H1 | Translated ("خطط eSIM لـ Nauru", "Plans eSIM pour Nauru") |
| Destination body | Partly untranslated ("eSIM data plans for Nauru." inside the Arabic page) |
| Guide `inLanguage` | `"en"` even on `/ar/`, `/fr/`, `/es/` |
| Exact shared 8-grams (EN↔ES/AR) | Destination 106/92; guide 231/665; region 166/1,124; plan 22; legal ~0 |

So the localized surface is a mix: destinations carry genuine translation, plans are a translated shell around English product data, guides mislabel their language.

### 6. The 1,062 duplicate URLs

Full evidence and the per-group matrix are in `docs/GSC-BING-SETUP-REPORT.md` Part 1F. Summary:

- GSC exported 1,000 of 1,062 rows (the drilldown is capped at 1,000).
- **892 plan URLs (89.2%)**, 104 destination URLs (10.4%), 4 filtered listing URLs (0.4%).
- **350 are English** (318 plans, 32 destinations) — the duplicate problem is not confined to localized pages.
- Google-selected canonicals: `/plans/esim-nr-3-15` → `/plans/esim-nz-1-7`; `/ar/plans/esim-gy-10-daily` → `/ar/plans/esim-ch-1-7`. Both are **different products in the same locale**.
- 84.8% of duplicated plan slugs appear only once, in one locale — they have no cross-locale twin to canonicalise against.
- 35/36 sampled URLs return 200 with a self-referencing canonical today; GSC recorded "User-declared canonical: None" for the 2026-11-28/30 crawls.

**Conclusion:** the bucket is not caused by localized pages pointing at themselves instead of English. It is caused by near-duplicate plan pages (293–367 words, ~30% shared 6-grams, differing only by country/data/validity/price) plus a crawl-time absence of canonicals. Canonicalising localized → English would be the wrong fix.

### 7. Live vs local branch

| Area | Live production | Local branch | Effect after deploy |
|---|---|---|---|
| Root JSON-LD | `WebSite` (`name` only) | `Organization` + `WebSite` with `@id`, `url`, `publisher` | ✅ improves entity clarity |
| Plan FAQ schema | absent | `FAQPage` added | ✅ |
| Plan `seller.url` | absent | added | ✅ |
| `/search`, `/privacy/request` | index, follow + in sitemap | `noindex, follow` + excluded | ✅ |
| Sitemap `lastmod` | request time for 3,712 URLs | omitted when catalog sync is null | ✅ |
| Sitemap hreflang | all 3,712 × 5 | unchanged | ❌ duplicate surface remains |
| Plan page content | 293–367-word template | unchanged | ❌ duplicate driver remains |
| Guide `inLanguage` | `"en"` on all locales | unchanged | ❌ |
| Guide `author`/dates/image | absent | unchanged | ❌ |
| Product `image` / `og:image` | absent | unchanged | ❌ |
| Region structured data | none | unchanged | ❌ |
| Soft 404 on `/guides/*`, `/es/regions/*` | 200 indexable | unchanged | ❌ |
| Localized blog | `noindex` + canonical → English | same | ✅ already correct |

### 8. Remaining risks

| Risk | Severity | Impact |
|---|---|---|
| 3,436 near-identical plan pages keep Google collapsing them | **Critical** | 1,062 duplicates, 1,601 discovered-not-indexed, 66 crawled-not-indexed; suppresses the entire catalogue |
| All 11,136 localized URLs remain advertised via hreflang/sitemap | **High** | Sustains crawl demand for pages that cannot rank independently |
| Product `image` missing | **High** | Merchant listings invalid (confirmed in GSC) |
| `og:image` empty, `twitter:card: summary` | **Medium** | Weak social/AI previews; no brand image in citations |
| Guide schema has no author/dates/image and wrong `inLanguage` | **Medium** | Weak E-E-A-T and wrong language signals |
| `/guides/*` and `/es/regions/*` soft 404s are indexable | **Medium** | Index bloat; Google may treat the pattern as low quality |
| Sitemap `lastmod` changes every request | **Medium** | Undermines freshness trust; wastes crawl budget |
| `INDEXNOW_KEY` unset | **Low** | No instant Bing/Yandex indexing |
| `llms.txt` counts off by one | **Low** | Cosmetic inconsistency with sitemap |

### 9. Deployment readiness verdict

**CONDITIONAL GO.**

- **GO on code quality:** 695/695 tests, 0 TypeScript errors, 0 lint errors, successful production build, no new blocking defect, no destructive or data-migration change in the SEO diff.
- **GO on the fixes it actually contains:** utility-page noindex, sitemap `lastmod`, Organization JSON-LD, plan FAQ schema, seller URL.
- **NOT GO on "SEO is fixed".** Deployment leaves the largest problem untouched: 89% of the duplicate bucket is plan pages whose content the branch does not change, and the sitemap still advertises all 11,136 localized URLs. Expect the 1,062 to persist through the next crawl.
- **Recommended sequence:** deploy → implement the Part 1F policy (localized plan `noindex` + hreflang/sitemap removal, routing-variant consolidation, filtered-listing `noindex`, uniqueness gate on plan pages) → add product/OG imagery and fix guide schema → request re-crawl → re-export the bucket after 2–4 weeks and judge against the new policy, not the old 1,062.

### 10. Limits of this verification

| Limit | Consequence |
|---|---|
| GSC drilldown caps at 1,000 rows | 62 of 1,062 URLs were not exported; percentages carry a small tail uncertainty |
| GSC indexing data is dated 2026-11-30 | The bucket describes crawls from 2026-11-28/30, not the current build |
| Google PageSpeed Insights quota exhausted (HTTP 429) | No Lighthouse lab or field Core Web Vitals data; performance remains unmeasured |
| Saily public pages returned 403 | Competitor comparison limited to Airalo and Nomad (captured 2026-12-02, AUD pricing) |
| No first-party reviews or ratings exist | None were invented; Product schema correctly omits `review`/`aggregateRating` |

---

## Phase 0 — Foundation (Pre-existing)

**Status:** Established

- Next.js 16 (Turbopack), Drizzle ORM with PGlite (local/tests) + Neon PostgreSQL (production)
- Catalog, plans, destinations, regions DB tables with slug-based routing
- 5 dynamic route groups: `/destinations/[slug]`, `/plans/[slug]`, `/regions/[slug]`, `/blog/[slug]`, `/guides/[slug]`
- i18n: 4 locales (en, es, ar, fr); `localizedMetadata` for canonical + hreflang

---

## Phase 1 — Technical Foundation (Pre-existing)

**Status:** Established

- **Canonical URLs:** English at `/{path}`; localized at `/{locale}/{path}`; `x-default` = English
- **robots.ts:** Wildcard `Allow: /` + explicit `Disallow` for `/admin`, `/checkout`, `/orders`, `/portal`
- **Dynamic rendering:** All public pages use `force-dynamic`; per-request CSP nonces via `x-nonce` header
- **Security headers:** CSP, HSTS, X-Frame-Options, X-Content-Type-Options in `lib/security-headers.ts`

---

## Phase 2 — Crawlability and AI Access (Pre-existing + Enhanced)

**Status:** Complete

### robots.txt
- **9 required AI crawlers** explicitly allowed: OAI-SearchBot, ChatGPT-User, GPTBot, Claude-SearchBot, Claude-User, ClaudeBot, PerplexityBot, Googlebot, Bingbot
- **5 additional crawlers:** CCBot, Google-Extended, Applebot-Extended, Meta-ExternalAgent, MistralAI-User
- Sitemap URL in robots.txt: `{siteUrl}/sitemap.xml`

### llms.txt / llms-full.txt
- Available at `/llms.txt` and `/llms-full.txt`
- HTTP Cache-Control: `public, max-age=3600, s-maxage=3600`
- `x-robots-tag: noindex` (correct — not in search results)
- Content: destination list, plan count, pricing summary, activation instructions

### IndexNow
- `/indexnow-key.txt` served from `INDEXNOW_KEY` env var (key not set; route ready for deployment)

---

## Phase 3 — Caching, Sitemap, Localization

**Status:** Complete

### Sitemap accuracy (Priority 1 fix)
- `getCatalogSyncTimestamp(db)`: returns `Date | null` from `max(supplierConnections.lastSyncAt)`
- When null, catalog pages (`/destinations/[slug]`, `/regions/[slug]`, `/plans/[slug]`) omit `lastModified` entirely — no fake dates
- Static pages fall back to `now` (request time)
- `/search` and `/privacy/request` **removed from `SITEMAP_STATIC_PATHS`** — both are `noindex`
- Thin blog category pages excluded via `MIN_INDEXABLE_CATEGORY_ARTICLES` filter
- Demo plan (`status: "demo"`) excluded from `getPublishedPlanSlugs`

### Localized hreflang
- `localizedMetadata` generates canonical + hreflang for all 4 locales + `x-default` on every public page
- Blog posts: `alternates: { canonical, languages: {} }` suppresses hreflang (English-only content)
- noindex pages (`/search`, `/privacy/request`) have hreflang set — acceptable; hreflang is a language relationship, not an indexing directive

### Cache configuration
- `cachedCatalogRead` using `unstable_cache` with `CATALOG_CACHE_TAG = "catalog"`, 6-hour revalidation
- `CATALOG_CACHE=off` env var disables caching (useful for admin catalog management)

---

## Phase 4 — Content Quality and Trust

**Status:** Complete

### Plan display name cleaning
- `cleanPlanDisplayName()` strips supplier noise: `"Japan 3GB 30Days FUP1Mbps"` → `"Japan 3GB 30Days"`
- Applied in `toPlanSummary`; original data preserved in DB
- FUP conditions are explained via the plan's `features` array instead

### Data freshness
- `app/destinations/[slug]/page.tsx`: shows real `lastSyncedAt` date when available, omits when null
- Uses `getCatalogSyncTimestamp(db)` — no fake timestamps

### Compatibility disclaimer (`app/compatibility/page.tsx`)
- Added visible callout after the compatibility checker:
  > "Device families shown are illustrative examples only. Verify eSIM support directly with the device manufacturer before purchasing."
  > "Data last reviewed: November 2026. Source: manufacturer specification pages (Apple, Samsung, Google)."
- `lib/compatibility.ts` exports `COMPATIBILITY_LAST_REVIEWED = "2026-11-01"` and `COMPATIBILITY_SOURCES` with 3 manufacturer URLs
- Translations added to all 4 locales

### Reviews policy
- `/about`: "Real stories, or no stories" section — no customer reviews, names, ratings, or scores are displayed until a verified-purchase mechanism is in place
- Review requirements stated: verified purchase evidence, date + destination, source link, correction process

### Product schema seller (Priority 3 fix)
- `app/plans/[slug]/page.tsx`: `seller: { "@type": "Organization", name: "ESIMPROVE", url: siteUrl }`
- Product `@id` with `#product` fragment, `brand: { "@type": "Brand", name: "ESIMPROVE" }`
- Offer: `InStock`/`OutOfStock` based on live `checkFulfillmentReadiness` — real-time accuracy

---

## Phase 5 — Structured Data and AI Visibility

**Status:** Complete

### Organization + WebSite JSON-LD (layout)
- `@id: "${base}/#organization"`, `@id: "${base}/#website"`
- WebSite `publisher` references Organization `@id`
- Served on every page via layout

### BreadcrumbList
- Destinations, plans, blog posts: proper BreadcrumbList with real `item` URLs

### CollectionPage + ItemList (destination pages)
- `@type: ["CollectionPage", "ItemList"]`
- `numberOfItems`, `itemListElement` for up to 10 plans

### FAQPage (destination pages)
- FAQ questions backed by real plan data:
  - "How quickly do I receive my eSIM?" — based on delivery policy
  - "Will it work on my phone?" — references compatibility guide
  - "How much does the cheapest plan cost?" — `fromPrice` from real data

### Product + Offer (plan pages)
- `@type: "Product"`, `sku: plan.slug`, real `price`/`priceCurrency`
- `availability`: `InStock` or `OutOfStock` from live fulfillment check
- `additionalProperty`: data allowance, validity, coverage, networks

### FAQPage (plan pages) — Priority 2 addition
- Added to `app/plans/[slug]/page.tsx` using only verified plan facts
- FAQ questions generated from `plan.features` array and plan fields:
  - "How much data does this plan include?" — detects fixed/daily/unlimited data types from features
  - "How long is this plan valid for?" — uses `plan.validityDays` + activation timing from features
  - "Which countries or regions does this plan cover?" — uses `plan.coverageSummary`
  - "How do I activate this eSIM after purchase?" — standard activation policy
- FUP conditions detected from features: "per day, then reduced speed", "then service pauses", "fair use"
- Visible FAQ `<section>` with `faq-question`/`faq-answer` classes added to plan page
- FAQ question labels translated into all 4 locales (en, es, ar, fr); answers use real data values

### Article JSON-LD (blog posts)
- `@type: "Article"`, `"@id": "${url}#article"`, `inLanguage: "en"`
- `publisher` references Organization `@id`
- `datePublished`, `dateModified` from article data

---

## Phase 6 — Baseline, Monitoring, Roadmap

**Status:** Documented in `docs/GEO-SEO-BASELINE.md`

See `docs/GEO-SEO-BASELINE.md` for:
- **Phase 6A:** Indexable URL inventory (3,724 English URLs + 11,136 advertised localized URLs = 14,860 total), noindex page list, technical health snapshot
- **Phase 6B:** 10 AI visibility test prompts with recording methodology
- **Phase 6C:** Monitoring recommendations (GSC, Bing, Sentry, broken URLs, structured data)
- **Phase 6D:** Prioritized roadmap (Critical/High/Medium/Low with complexity and external-access flags)

---

## Priority Fixes Applied (this session)

### Priority 1: 404 behavior and sitemap
| Item | Status |
|---|---|
| `notFound()` in `generateMetadata` AND default export — all 5 dynamic routes | ✅ Verified (static code analysis) |
| `tests/route-404.test.ts` — 10 tests | ✅ Created and passing |
| `getCatalogSyncTimestamp` returns `Date` or `null` | ✅ Fixed |
| Sitemap omits `lastModified` when null | ✅ Fixed |
| `/search`, `/privacy/request` removed from `SITEMAP_STATIC_PATHS` | ✅ Fixed |
| OG default image | ✅ N/A — only an SVG mark exists (`public/brand/esimprove-mark.svg`); no raster asset for a default OG image. Blog has dynamic OG via `app/og/blog/[slug]/route.tsx`. Needs design before it can be added. |
| Thin blog categories excluded from sitemap | ✅ Verified (pre-existing `MIN_INDEXABLE_CATEGORY_ARTICLES` filter) |

### Priority 2: FUP/APN/plan FAQs
| Item | Status |
|---|---|
| FUP conditions from `plan.features` array | ✅ Detected and surfaced in FAQ answers |
| Plan-level FAQs using verified data | ✅ Added to plan page (data, validity, coverage, activation) |
| APN/hotspot info | ✅ N/A — not available in `PlanSummary`; only in `supplierMetadata` which is intentionally not exposed |
| FAQ translations (all 4 locales) | ✅ Added |
| Duplicate detection | ✅ Pre-existing `detectDuplicatePlans()` with Jaccard similarity ≥ 0.6 in `lib/catalog-duplicates.ts` |

### Priority 3: Product schema
| Item | Status |
|---|---|
| `seller.url: siteUrl` added | ✅ Fixed |
| ProductGroup for plan variants | ✅ N/A — not implemented; would require schema redesign and DB changes. Documented in Phase 6D roadmap. |
| All schema fields backed by real data | ✅ Verified |

### Priority 4: Trust and localization
| Item | Status |
|---|---|
| About page trust content | ✅ Reviewed — comprehensive reviews policy, no unverified claims, company section in place |
| Compatibility disclaimer with source links | ✅ Added (Phase 4) |
| Localized hreflang across all public pages | ✅ Verified — `localizedMetadata` handles all pages; blog suppresses |
| Untranslated content not advertised as translated | ⚠️ **Revised 2026-12-03** — live verification contradicts the earlier assessment. Plan H1s remain English on `/ar/`, `/fr/`, `/es/` while hreflang advertises those pages as translated, and localized guides declare `inLanguage: "en"`. Recommendation changed to `noindex` + hreflang removal for localized plans until product data is translated (see GSC report Part 1F) |

---

## Files Changed (this session)

| File | Change |
|---|---|
| `lib/catalog.ts` | Added `getCatalogSyncTimestamp()` returning `Date` or `null`; added `cleanPlanDisplayName()` |
| `lib/sitemap.ts` | Uses `getCatalogSyncTimestamp`; omits `lastModified` when null; removed `/search` and `/privacy/request` from static paths; removed unused `desc` import |
| `lib/compatibility.ts` | Added `COMPATIBILITY_LAST_REVIEWED`, `COMPATIBILITY_SOURCES` exports |
| `lib/catalog-duplicates.ts` | New file — `detectDuplicatePlans()` with Jaccard word-set similarity |
| `lib/seo.ts` | Organization/WebSite JSON-LD with `@id` fragments; Article JSON-LD with `inLanguage`, publisher `@id` |
| `lib/i18n/dictionaries/en.ts` | Added: `dest.factUpdated`, `regions.plansBadgeOf`, `plan.faqTitle`, `plan.faqDataQ`, `plan.faqValidityQ`, `plan.faqCoverageQ`, `plan.faqActivationQ/A`, `compatibility.illustrativeNote/lastChecked` |
| `lib/i18n/dictionaries/ar/content.ts` | Same keys in Arabic |
| `lib/i18n/dictionaries/fr/content.ts` | Same keys in French |
| `lib/i18n/dictionaries/es/content.ts` | Same keys in Spanish |
| `app/destinations/[slug]/page.tsx` | Added `getCatalogSyncTimestamp`; data freshness row; CollectionPage+ItemList+FAQPage JSON-LD |
| `app/plans/[slug]/page.tsx` | Added plan FAQs (Priority 2); FAQPage JSON-LD; `seller.url: siteUrl` (Priority 3) |
| `app/regions/[slug]/page.tsx` | Removed unused `nonce` variable and `headers` import |
| `app/compatibility/page.tsx` | Added illustrative data disclaimer callout |
| `app/blog/[slug]/page.tsx` | Suppresses hreflang; adds `inLanguage: "en"` to Article JSON-LD |
| `app/search/page.tsx` | Added `robots: { index: false, follow: true }` |
| `app/privacy/request/page.tsx` | Added `robots: { index: false, follow: true }` |
| `app/layout.tsx` | Added `googleBot` indexing metadata |
| `tests/route-404.test.ts` | New — 10 tests: static + integration 404 guard checks |
| `tests/seo-schema.test.ts` | New — 18 tests: JSON-LD, sitemap paths, duplicate detection |
| `tests/sitemap-routes.test.ts` | Added tests verifying noindex pages excluded from sitemap |
| `docs/GEO-SEO-BASELINE.md` | New — Phase 6A/B/C/D baseline document |
| `docs/GEO-SEO-PHASES-0-6-REPORT.md` | This file |

---

## Not Implemented (by design)

| Item | Reason |
|---|---|
| OG default raster image | No raster asset exists. Only `public/brand/esimprove-mark.svg`. Needs a designer to produce a proper OG template before this can be added. |
| APN / hotspot instructions on plan pages | `supplierMetadata.ipExport` exists in the DB but is intentionally not exposed in `PlanSummary` to prevent leaking raw supplier data. Would need a schema change to expose a safe, human-readable "hotspot supported" boolean. |
| ProductGroup for plan variants | Requires DB schema changes to represent variant relationships. Documented in Phase 6D roadmap as High priority. |
| Full translation of supplier data | Product names and descriptions from supplier are English. Translating them requires either supplier-side localization or manual translation workflow — neither is in scope for this iteration. |
| Customer reviews | No verified-purchase mechanism connected yet. /about explicitly states no reviews will be shown until verified. |
| Competitor comparison content | Only publishable with verified, dated data. Not fabricated. |

---

## Additional Fixes (2026-12-03 Session)

| File | Change |
|---|---|
| `app/blog/[slug]/page.tsx` | M2 fix: localized blog URLs (`/fr/blog/…`, `/es/blog/…`) now `noindex, follow` with canonical → English URL. Consistent with `blogMetadata` behavior for category/index pages. |
| `tests/phase4-analytics.test.ts` | Vitest timeout fix: `beforeAll` creates 3 PGlite DBs in parallel with `Promise.all` instead of sequentially, with 90s timeout. Full suite no longer times out. |

### Deliberately not changed during live verification

The 2026-12-03 session was read-only. These were identified but not implemented, because each changes product/SEO policy and needs a decision:

| Item | Why it was not changed |
|---|---|
| Localized plan `noindex` / hreflang removal | Central recommendation of this report; requires deciding whether localized plans stay in the sitemap and whether the 574 URLs are temporarily de-indexed. |
| Plan-page content differentiation | Requires product-data work (per-plan coverage/FUP/network notes) or merging routing variants; not a metadata-only change. |
| Product `image` and default `og:image` | No raster asset exists; needs design, and a wrong/borrowed image would be a trust regression. |
| Guide `Article` author/dates/image and `inLanguage` | Needs named authorship and publication dates that do not exist yet; inventing them is prohibited. |
| Region `BreadcrumbList`/`CollectionPage` | Low priority; region pages are thin and may be consolidated instead. |
| Soft-404 fix for `/guides/*` and `/es/regions/*` | Root cause is the global streaming boundary; needs a routing-level fix and regression tests. |

---

## Notes

- **Nothing is committed, pushed, deployed, or released.** All changes are local on branch `feat/nodereal-crypto-checkout`.
- Production deployment requires explicit approval.
- External service setup (GSC, Bing Webmaster Tools, IndexNow, Sentry, review platform) is documented in Phase 6C but requires separate setup steps with external access.
