# GEO/SEO Baseline — Esimprove
*Established: December 2026. Source: local code audit and static analysis.*

---

## Phase 6A — Indexable URL Inventory

*Updated 2026-12-03 with measured production counts. Earlier versions used design-time estimates; those are superseded.*

**English sitemap (`https://esimprove.com/sitemap.xml`, 2026-12-03):**

| Page type | Measured `<loc>` count | Notes |
|---|---:|---|
| Plan pages | **3,436** | Every `published` plan; 20 of the URLs in GSC's duplicate bucket are routing variants (`-iij`, `-nonhkip`, `-nonhk`) |
| Destination pages | **245** | One per supported country + multi-country bundles |
| Region pages | **9** | Thin; no `BreadcrumbList` or `CollectionPage` |
| Guide pages | **7** | Static guides in `lib/guides.ts` |
| Blog articles | **12** | English-only; no hreflang |
| Static informational pages | **15** | Includes `/about`, `/contact`, `/compatibility`, legal pages, `/destinations`, `/plans`, `/regions`, `/guides`, `/blog` |
| **Total English `<loc>`** | **3,724** | |

**Localized surface (advertised, not separate `<loc>` entries):**

| Metric | Count |
|---|---:|
| Non-blog URLs carrying hreflang alternates | 3,712 |
| Locales (es, ar, fr) | 3 |
| **Localized URLs advertised** | **11,136** |
| `xhtml:link` alternates in sitemap | 18,560 (5 per non-blog URL) |
| **Total addressable URLs (English + localized)** | **14,860** |

Google's own inventory on 2026-12-03: **6,630 indexed / 2,930 not indexed** — i.e. it knows roughly two-thirds of the addressable surface.

### Noindex pages (intentionally excluded)
| Path | Reason | Live state 2026-12-03 |
|---|---|---|
| `/search` | Utility/query page; thin content | ❌ still `index, follow` and still in sitemap |
| `/privacy/request` | Utility form page | ❌ still `index, follow` and still in sitemap |
| `/admin/*` | Disallowed in robots.txt | ✅ |
| `/checkout/*` | Transactional, disallowed | ✅ |
| `/orders/*` | Account-specific, disallowed | ✅ |
| `/portal/*` | Account-specific, disallowed | ✅ |
| Demo plan page | `isDemo=true` renders with `noindex` | ✅ |
| Localized blog posts | English-only content; noindex + canonical → English | ✅ |

The `/search` and `/privacy/request` fixes exist in the local branch but are **not deployed**.

---

## Phase 6A — Technical Health Snapshot

### robots.txt
- **Status**: Generated dynamically from `lib/robots.ts` via `app/robots.ts`
- Wildcard rule: `Allow: /` with explicit `Disallow` for admin/checkout paths
- Named AI and search crawlers with explicit `Allow: [/, /llms.txt, /llms-full.txt]`
- Crawlers covered: Googlebot, Bingbot, DuckDuckBot, Applebot, YandexBot,
  OAI-SearchBot, ChatGPT-User, GPTBot, Claude-SearchBot, Claude-User, ClaudeBot,
  PerplexityBot, Perplexity-User, Google-Extended, Applebot-Extended,
  Meta-ExternalAgent, MistralAI-User, CCBot
- Sitemap URL: `{siteUrl}/sitemap.xml`

### sitemap.xml
- **Status**: Dynamic route at `/sitemap.xml` via Next.js `app/sitemap.ts`
- **Measured 2026-12-03**: 3,724 `<loc>` URLs, 18,560 `xhtml:link` alternates, two distinct `lastmod` values only
- **Live defect**: 3,712 URLs use request time as `lastmod` and the value changes on every request; only the 12 blog URLs carry a stable date
- **Local fix (not deployed)**: `lastModified` for catalog pages = `max(supplierConnections.lastSyncAt)`; omitted entirely when null; static pages fall back to `now`; guides use `2026-10-01`
- **Local fix (not deployed)**: noindex pages excluded (`/search`, `/privacy/request`)
- Localized alternates included for all catalog and static pages — this is the mechanism that advertises the 11,136-URL localized surface
- Blog entries: English-only, no hreflang

### Localized duplicate surface

Every non-blog page advertises hreflang for `en`, `es`, `ar`, `fr` and `x-default`, and every localized page is `index, follow` with a **self-referencing** canonical. That is a deliberate design choice, not a bug, but it is the input to Google's duplicate report:

| Fact | Value |
|---|---:|
| Localized plan URLs advertised | 10,308 (3,436 × 3) |
| Localized destination URLs advertised | 735 (245 × 3) |
| Other localized URLs advertised | 93 (31 × 3) |
| **Total** | **11,136** |

GSC's 2026-12-03 duplicate sample (1,000 of 1,062 rows) is 89.2% plan pages, 10.4% destinations. 35% of the sample is **English**, and Google's selected canonicals for two inspected pages were **different plans in the same locale**. The evidence therefore does **not** support a "localized pages duplicate English" diagnosis; see `docs/GSC-BING-SETUP-REPORT.md` Part 1F.

### Canonical policy by group (decided 2026-12-03)

| Group | Canonical / indexing decision |
|---|---|
| Localized **plan** pages | `noindex, follow`; remove hreflang and sitemap alternates; re-index only after product data is translated and the page has unique value. **Do not** canonicalise to English |
| Localized **destination** pages | Keep self-canonical and indexable; finish the body translation. **Do not** canonicalise to English — they contain real translated H1/FAQ content |
| Localized **region** pages | `noindex, follow` until expanded and translated |
| Localized **guide** pages | Fix `inLanguage` and add author/dates, or `noindex` until translated |
| Localized **blog** | Already `noindex, follow` + canonical → English; keep |
| Filtered listings (`?destination=`, `?page=`) | Canonical to base listing (already true) and add `noindex, follow`; stop internal links to crawlable filters |
| English **plan** pages | Keep only plans that pass a uniqueness bar; consolidate routing variants; merge thin pages into the destination page (301) or `noindex` |
| English **destinations** | Keep self-canonical and indexable |

### llms.txt / llms-full.txt
- **Status**: Available at `/llms.txt` and `/llms-full.txt`
- **Measured 2026-12-03**: 200, `text/markdown; charset=utf-8`, `X-Robots-Tag: noindex`, 11,745 bytes (`llms-full.txt` 75,455 bytes); reports 3,435 plans / 244 countries vs sitemap 3,436 / 245
- Cache-Control previously documented as `public, max-age=3600, s-maxage=3600` (not re-measured 2026-12-03)

### Canonical URLs
- English pages: `https://esimprove.com/{path}`
- Localized pages: `https://esimprove.com/{locale}/{path}` (es, ar, fr)
- x-default: always points to English URL
- Blog posts: suppress all hreflang (English-only content) ✓
- **Measured 2026-12-03**: 35/36 sampled duplicate-bucket URLs return a self-referencing canonical in the initial `<head>`; the one exception is `/fr/plans?destination=…`, which correctly canonicalises to `/fr/plans`. All 36 are `index, follow`.
- **Contradiction to resolve**: GSC's 2026-11-28/30 crawl snapshots record "User-declared canonical: None" for the same URLs. Re-crawl is required before the 1,062 figure can be re-judged.

### Structured data (live build, 2026-12-03)
| Schema type | Pages | Verified state |
|---|---|---|
| Organization | — | ❌ **Missing live** (local branch adds it) |
| WebSite | All pages | ⚠️ `name` only — no `url`, `@id`, `publisher`, `logo`, `sameAs` |
| BreadcrumbList | Destinations, plans, blog, guides | ✅ present |
| Product + Offer / AggregateOffer | Plans, destinations | ⚠️ no `image`; plan `seller` has only `name`; destination `AggregateOffer` lacks `url`/`availability`/`seller` |
| FAQPage | Destinations, blog | ✅ present; ❌ missing on plans live (local branch adds it) and on the homepage (13 visible FAQ items) |
| Article / BlogPosting | Guides, blog | ✅ blog complete; ⚠️ guides lack `author`, `datePublished`, `dateModified`, `image`, and declare `inLanguage: "en"` on every locale |
| CollectionPage + ItemList | Destinations | ❌ not present live (local branch adds it) |
| Region pages | 9 | ❌ no structured data beyond root `WebSite` |

### Soft 404s and thin pages
- **Code-level**: region pages with no data call `notFound()`; plan pages with status ≠ `published` call `notFound()`
- **Live verification 2026-12-03**: the root `app/loading.tsx` streaming boundary still produces HTTP 200 soft 404s:
  - `/guides/does-not-exist` → 200, `index, follow`
  - `/es/regions/does-not-exist` → 200, `index, follow`
  - `/es/guides/does-not-exist` → 200, `noindex` (inconsistent)
  - `/destinations|plans|blog/does-not-exist` → 200, `noindex`
  - unknown static paths → real 404
- **Known thin pages**: localized plan pages are a translated shell around English product data (293–367 rendered words, ~30% shared 6-grams with any other plan). Localized destinations are partly translated (H1/FAQ translated, body sentence still English).
- **Plan page duplication**: 3,436 plan pages differ only by country, data, validity and price. `lib/catalog-duplicates.ts` can detect pairs at Jaccard ≥ 0.6 but is not wired into any indexing decision.

### Internal linking
- Each destination page links to: region page, related plans, editorial guides
- Each plan page links to: destination page, plans listing, related plans in same destination
- Region pages link to: individual destinations within the region
- Blog posts link to: related destination/guide pages via editorial data

---

## Phase 6B — AI Visibility Testing Plan

Use these prompts periodically to evaluate Esimprove's visibility in AI search systems.
Run against: ChatGPT (GPT-4o web), Perplexity, Claude.ai, Google AI Overviews, Bing Copilot.

### Standard test prompts

```
1. "Recommend eSIM providers for Japan travel"
2. "Compare eSIM options for a 10-day trip to Europe"
3. "What are reliable eSIM options for Vietnam?"
4. "How do I choose an eSIM for international travel?"
5. "Is Esimprove a legitimate eSIM store?"
6. "Best travel eSIM for the United States"
7. "eSIM for Thailand — which provider should I use?"
8. "Airalo vs other eSIM providers for Japan"
9. "How does travel eSIM activation work?"
10. "Where can I buy a prepaid eSIM for Europe?"
```

### What to record for each prompt

| Metric | How to record |
|---|---|
| Esimprove mentioned? | Yes / No |
| esimprove.com cited? | Yes, with URL / Yes, without URL / No |
| Cited page relevant? | Yes (destination/plan page) / Partial / No |
| Information accurate? | Yes / Partially / No (note error) |
| Competitors mentioned | List names |
| Date of test | ISO date |
| AI system + version | e.g. "ChatGPT GPT-4o, 2026-12-01" |

### Baseline expectations (pre-implementation)
- Esimprove is a relatively new entrant; initial visibility across AI systems may be low
- Do not claim or assume any AI system recommends Esimprove until verified
- Track month-over-month changes after SEO improvements are deployed

---

## Phase 6C — Monitoring Recommendations

### Critical (set up before launch)

1. **Google Search Console**
   - Verify site ownership using the `gscVerificationToken` in the Admin → SEO settings
   - Submit `sitemap.xml`
   - Monitor: index coverage, mobile usability, Core Web Vitals, structured data errors

2. **Bing Webmaster Tools**
   - Verify via `BING_SITE_VERIFICATION` environment variable (HTML meta tag)
   - Submit sitemap
   - IndexNow key: set `INDEXNOW_KEY` env var — route `/indexnow-key.txt` is already built

3. **Sentry** (already integrated)
   - Monitor: runtime errors, page load failures, API errors that could affect indexability

### High priority

4. **Broken URL detection**
   - Use a weekly crawl with Screaming Frog, Sitebulb, or ahrefs Site Audit
   - Target: 404s on catalog pages (deleted plans or destinations should redirect)

5. **Structured data validation**
   - Use Google's Rich Results Test on key page types after deployment
   - Monitor for Product, BreadcrumbList, FAQPage, Article errors in GSC

6. **Sitemap validation**
   - Validate sitemap.xml with GSC after any major catalog change
   - Check that noindex pages are absent from sitemap

### Medium priority

7. **Catalog freshness**
   - The `supplierConnections.lastSyncAt` timestamp is used for sitemap `lastModified`
   - Set up an alert if `lastSyncAt` is > 24 hours old (supplier sync may have failed)

8. **Core Web Vitals**
   - Monitor LCP, CLS, INP via GSC or a RUM tool
   - Catalog pages (destination, plan) are the highest-priority pages for performance

9. **AI crawler access**
   - Periodically fetch `robots.txt` and verify AI crawlers are still allowed
   - Check server logs (or Cloudflare analytics) for OAI-SearchBot, GPTBot, ClaudeBot activity

### Lower priority

10. **Customer feedback collection**
    - After completed orders, consider sending an email requesting a review
      (e.g., Trustpilot or Google Reviews) — requires explicit customer opt-in
    - Do not collect reviews on the site without a verified-purchase mechanism
    - See about page: review policy states no unverified reviews

11. **Localization quality**
    - Periodically review non-English pages for content accuracy
    - AR, FR, ES UI strings are translated; product names and descriptions are English
    - If full translation of product content is added, verify `inLanguage` per-page

---

## Phase 6D — Prioritized Remaining Work

### Critical
| Item | Benefit | Complexity | Requires external access |
|---|---|---|---|
| Implement the per-group indexing policy (localized plan `noindex` + hreflang/sitemap removal) | Stops advertising 574 localized plan URLs that Google already treats as duplicates; focuses crawl budget on pages that can rank | Medium | No |
| Raise plan-page uniqueness or merge routing variants | Removes the root cause of 89% of the 1,062 duplicates | High | No |
| Fix 200 soft 404s on `/guides/*` and `/es/regions/*` | Prevents index bloat and quality dilution | Medium | No |
| Deploy Phase 0–4 changes to production | Activates utility-page noindex, sitemap `lastmod`, Organization JSON-LD, plan FAQ schema | Low | Yes — Netlify deploy |
| Submit sitemap.xml to GSC and Bing | Accelerates indexing | Low | Yes — GSC and Bing account |
| Set `INDEXNOW_KEY` env var | Instant Bing/Yandex indexing on catalog changes | Low | Yes — IndexNow key from Bing |
| Fix any 404s on redirected/deleted catalog pages | Preserves link equity | Medium | No (local), Yes (verify in prod) |

### High priority
| Item | Benefit | Complexity | Requires external access |
|---|---|---|---|
| Product `image` + default `og:image` | Fixes the Merchant listings critical error; improves social/AI previews | Low (design) | No |
| Guide `Article` author, dates, image, per-locale `inLanguage` | Correct E-E-A-T and language signals | Low | No — requires named authorship |
| Complete destination translation (body copy) | Makes the hreflang claim true | High | Yes — translation resources |
| Collect genuine customer reviews | Increases trust signals | Medium | Yes — customer emails, review platform |
| Add `ProductGroup` for plan variants | Better Google Shopping visibility | Medium | No |
| Expand guide content (how to compare eSIMs, Japan, Europe, USA, Thailand, Vietnam) | Long-tail search traffic | Medium | No — write factual guides |
| Add APN/activation instructions per destination | Direct answer-engine source | High | Yes — verify per destination/supplier |
| Competitor comparison content (non-fabricated) | High-intent keywords | High | Yes — verify competitor prices |

### Medium priority
| Item | Benefit | Complexity | Requires external access |
|---|---|---|---|
| Full translation of destination/plan descriptions | Improved multilingual SEO | Very High | Yes — translation resources |
| Add `datePublished`/`dateModified` to destination CollectionPage | Freshness signal | Low | No |
| Verify compatibility data against manufacturer spec pages | Trust; avoids false claims | Medium | Yes — Apple/Samsung/Google docs |
| Add IndexNow submission on catalog sync completion | Faster Bing indexing | Low | No (local), yes (key) |
| Blog content expansion (practical travel eSIM guides) | AI search citations | Medium | No |

### Low priority
| Item | Benefit | Complexity | Requires external access |
|---|---|---|---|
| Dedicated trust/legitimacy page (beyond /about) | Direct "is this legit?" searches | Low | No |
| Breadcrumbs on region pages | Minor structured data improvement | Low | No |
| Blog tag and category consolidation | Prevents thin pages | Low | No |
| Localized blog content (ES/AR/FR) | Multilingual search traffic | Very High | Yes — translation |
| Monitor AI recommendation frequency | Measurement baseline | Low | Yes — AI system access |

---

## Notes

- Counts in Phase 6A are measured from the live sitemap on 2026-12-03, not estimates. Google's own inventory for the same day was 6,630 indexed / 2,930 not indexed.
- The 1,062 "Duplicate without user-selected canonical" URLs were exported and grouped on 2026-12-03: 89.2% plan pages, 10.4% destinations, 0.4% filtered listings; 35% English; Google's selected canonicals for two inspected pages were different plans in the **same** locale. See `docs/GSC-BING-SETUP-REPORT.md` Part 1F.
- All items above are **not committed, not deployed**. This is a local implementation only.
- Production deployment requires explicit user approval.
- External service access (GSC, Bing, IndexNow, review platforms) requires separate setup.
- Competitor comparison content must only be published with verified, dated data.
  Do not fabricate competitor prices or feature claims.
