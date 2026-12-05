# Google Search Console & Bing Webmaster Tools — Setup & Audit Report
*Completed: 2026-12-03*
*Status: Live data from production accounts — changes made noted below*

---

## Summary of Actions Taken

| Action | Status |
|---|---|
| GSC ownership verification confirmed | ✅ Already verified via DNS |
| GSC sitemap submission status checked | ✅ Checked — issue found |
| GSC page indexing report audited | ✅ All 7 categories captured |
| GSC duplicate-URL export analysed | ✅ 1,000 of 1,062 rows exported and grouped (2026-12-03) |
| GSC URL inspection (3 URLs + 3 duplicate URLs) | ✅ Done |
| GSC search performance baseline | ✅ Captured |
| Bing site access confirmed | ✅ Already added |
| Bing sitemap submitted | ✅ Submitted 2026-12-03 (now processing) |
| Bing IndexNow status | ❌ Not configured — needs `INDEXNOW_KEY` env var |
| Bing AI Performance baseline | ✅ Captured |
| Bing Site Scan | ✅ Initiated 2026-12-04 — scan "ESIMPROVE Full Scan 2026-12-04" queued |

---

## Part 1: Google Search Console

### A. Property & Ownership

- **Property type**: Domain (`sc-domain:esimprove.com`)
- **Account**: `/u/1/` (second Google account)
- **Ownership method**: Domain name provider (DNS TXT record)
- **Status**: ✅ **Successfully verified** — "You are a verified owner"
- **Last checked**: 2026-12-03

---

### B. Sitemaps

| Sitemap URL | Type | Status | Discovered pages |
|---|---|---|---|
| `https://esimprove.com/sitemap.xml` | Sitemap | ✅ Success | 3,589 |
| ~~`https://esimprove.com/blog/europe-esim-multiple-countries`~~ | Unknown | ~~❌ 1 error~~ → **✅ Removed** | 0 |

**✅ Resolved (2026-12-03): Bad sitemap entry removed.**
The URL `https://esimprove.com/blog/europe-esim-multiple-countries` was a blog post accidentally submitted as a sitemap. It has been removed from GSC sitemaps. No pages were affected.

---

### C. Page Indexing

**Last update:** 2026-11-30

| Status | Count |
|---|---|
| ✅ Indexed | **6,630** |
| ⚠️ Not indexed | **2,930** (7 reasons) |

#### Why pages aren't indexed

| Reason | Source | Pages | Action |
|---|---|---|---|
| Duplicate without user-selected canonical | Website | **1,062** | ⚠️ High priority — analysed row-by-row in Part 1F; not fixed by deploying the pending branch |
| Discovered — currently not indexed | Google systems | **1,601** | ℹ️ Normal — Google queue |
| Page with redirect | Website | **191** | ℹ️ Expected — www→non-www, old URLs |
| Crawled — currently not indexed | Google systems | **66** | ⚠️ Check for thin content |
| Excluded by 'noindex' tag | Website | **8** | ✅/⚠️ See breakdown below |
| Alternate page with proper canonical tag | Website | **4** | ✅ Expected — localized hreflang |
| Duplicate, Google chose different canonical than user | Google systems | **1** | ℹ️ Minor |

#### Noindex pages (8) — breakdown

| URL | Expected? |
|---|---|
| `https://esimprove.com/blog/category/esim-tips-tutorials` | ✅ Thin category page |
| `https://esimprove.com/es/blog/category/esim-tips-tutorials` | ✅ Thin category page (es) |
| `https://esimprove.com/es/blog/category/connectivity-technology` | ✅ Thin category page (es) |
| `https://esimprove.com/es/blog/category/destination-guides` | ✅ Thin category page (es) |
| `https://esimprove.com/es/blog/category/travel-esim-guides` | ✅ Thin category page (es) |
| `https://esimprove.com/ar/blog/category/travel-esim-guides` | ✅ Thin category page (ar) |
| `https://esimprove.com/fr/blog/japan-esim-travel-guide` | ✅ **Now intentional — blog posts noindex on non-English locales (fixed 2026-12-03)** |
| `https://esimprove.com/es/blog/whatsapp-with-esim-keep-number` | ✅ **Now intentional — blog posts noindex on non-English locales (fixed 2026-12-03)** |

> **Analysis of "Duplicate without user-selected canonical" (1,062):**
>
> The full drilldown was exported and analysed on 2026-12-03. The earlier hypothesis — that these are localized catalog pages whose canonical should point at the English URL — is **not supported by the data**. See **Part 1F** below for the row-level breakdown, the two URL inspections that show Google selecting a *different plan page in the same locale*, and the per-group decision matrix.
>
> Short version: 89.2% of the exported URLs are plan pages; 35% are English URLs; Google's selected canonical for both an English and an Arabic plan was a different plan in the same language. The driver is near-duplicate plan pages plus a crawl-time absence of declared canonicals, not the localization layer.

---

### D. URL Inspection

#### `https://esimprove.com/` (homepage)

| Check | Result |
|---|---|
| Index status | ✅ URL is on Google |
| Page indexing | ✅ Indexed |
| HTTPS | ✅ Served over HTTPS |
| Enhancements | None flagged |

#### `https://esimprove.com/destinations/japan`

| Check | Result |
|---|---|
| Index status | ✅ URL is on Google |
| Page indexing | ✅ Indexed |
| HTTPS | ✅ Served over HTTPS |
| Product snippets | ✅ 1 valid item — "Japan eSIM plans" |
| — Non-critical: | Missing "review" (optional), Missing "aggregateRating" (optional) |
| Breadcrumbs | ✅ 1 valid item |
| Last crawled | Nov 28, 2026, 9:05 AM |

Schema fields confirmed in Google's index:
- `type`: Product
- `id`: `https://esimprove.com/destinations/japan#product`
- `name`: "Japan eSIM plans"
- `description`: "Compare 55 prepaid Japan eSIM data plans from $3.76: 100 MB to Unlimited, valid 1 to 180 days..."
- `category`: "Prepaid travel eSIM data plan"

#### `https://esimprove.com/plans/esim-jp-3-30`

| Check | Result |
|---|---|
| Index status | ⚠️ URL is on Google, but has issues |
| Page indexing | ✅ Indexed |
| HTTPS | ✅ Served over HTTPS |
| Product snippets | ✅ 1 valid item (non-critical issues only) |
| — Non-critical: | Missing "review", Missing "aggregateRating" (both optional — no verified reviews policy) |
| Merchant listings | ❌ **1 invalid item** |
| — Critical: | **Missing field "image"** — required for Merchant listings |
| — Non-critical: | Missing "hasMerchantReturnPolicy" (optional), Missing "shippingDetails" (optional — digital delivery) |
| Breadcrumbs | ✅ 1 valid item |
| Last crawled | Nov 29, 2026, 2:53 AM |

Schema fields confirmed in Google's index:
- `type`: Product
- `id`: `https://esimprove.com/plans/esim-jp-3-30#product`
- `name`: "Japan eSIM — 3 GB, 30 days"
- `description`: "Japan eSIM with 3 GB for 30 days at $5.33. Networks: NTT Docomo (5G), Rakuten Mobile (5G), KDDI/au (5G), SoftBank (5G)..."
- `sku`: esim-jp-3-30
- `category`: "Prepaid travel eSIM data plan"
- `brand.name`: ESIMPROVE
- `offers.type`: Offer
- `additionalProperty`: Data allowance = 3 GB, Validity = 30 days, Coverage = Japan, Networks = NTT docomo (5G)...

> **On Merchant listings "image" critical error:** This requires a product image (`og:image` or JSON-LD `image` field) on plan pages. No per-plan or generic product image currently exists. The same OG image limitation noted in the GEO/SEO Phase 0–6 report applies here: a raster image asset needs to be designed before this can be fixed. The plan is eligible for Product snippets (the main rich result type) despite this — Merchant listings is a separate, more demanding feature.

---

### E. Search Performance Baseline

**Period:** 3 months | **Search type:** Web (text) | **Last updated:** 3.5 hours before audit

| Metric | Value |
|---|---|
| Total clicks | **2** |
| Total impressions | **1,320** |
| Average CTR | **0.2%** |
| Average position | **50.7** |

Chart trend: impressions growing, clicks minimal — consistent with early-stage indexing. Site first appeared in search data around early September 2026.

---

### F. Duplicate URL Forensics — the full 1,062 (2026-12-03)

**Source:** GSC → Pages → *Duplicate without user-selected canonical* → Export → `esimprove.com-Coverage-Drilldown-2026-12-03.zip`.
The drilldown table (and therefore the CSV) is capped at **1,000 rows**; 1,000 of the 1,062 URLs (94.2%) were exported. The 62 missing rows are not individually identifiable, so every percentage below is based on the 1,000-row sample and should be read as ±6% on the tail.

#### F1. Breakdown by locale and page type

| Locale | Plan | Destination | Other (filtered listing) | Total |
|---|---:|---:|---:|---:|
| English (no prefix) | 318 | 32 | 0 | **350** |
| Arabic (`/ar/`) | 310 | 39 | 0 | **349** |
| French (`/fr/`) | 227 | 26 | 4 | **257** |
| Spanish (`/es/`) | 37 | 7 | 0 | **44** |
| **Total** | **892 (89.2%)** | **104 (10.4%)** | **4 (0.4%)** | **1,000** |

- Every row was crawled on **2026-11-28 (980)** or **2026-11-30 (20)** — i.e. the bucket is a snapshot of crawls up to four days before this audit.
- No guide, region, blog, static or legal URL appears in the bucket.
- The four "other" rows are `https://esimprove.com/fr/plans?destination={australia,kuwait,mexico,vietnam}` — filtered listing URLs, not localized page variants.

#### F2. Duplicate rate by locale (normalised against the 3,436 plan / 245 destination inventory)

| Locale | Plan URLs in bucket | Share of 3,436 | Destination URLs in bucket | Share of 245 |
|---|---:|---:|---:|---:|
| English | 318 | 9.3% | 32 | 13.1% |
| Arabic | 310 | 9.0% | 39 | 15.9% |
| French | 227 | 6.6% | 26 | 10.6% |
| Spanish | 37 | 1.1% | 7 | 2.9% |

The rate is essentially flat for English/Arabic/French and collapses for Spanish. That pattern tracks **crawl coverage**, not translation quality: Google has crawled far fewer Spanish URLs, so fewer have been classified. It is not evidence that Spanish pages are better.

#### F3. The URLs are not locale twins — they are different plans

- 892 plan URLs resolve to **768 distinct plan slugs**.
- **651 slugs (84.8%) appear only once** in the bucket, in a single locale.
- 110 slugs appear in two locales and 7 in three.
- Only **74 English plan slugs** have a localized counterpart anywhere in the bucket, while 244 English-only slugs are duplicated against something outside it.
- 20 plan URLs (2.2% of plans) are routing suffixes of the same product (`-iij`, `-nonhkip`, `-nonhk`).

If localization were the cause, a localized URL would need an English twin in the bucket. For the large majority there is none. Google is therefore collapsing **different products**, not language variants.

#### F4. Google's own canonical selection (URL Inspection, 2026-12-03)

Two inspections returned a stable, interpretable result:

| Inspected URL | User-declared canonical | Google-selected canonical | Last crawl |
|---|---|---|---|
| `https://esimprove.com/plans/esim-nr-3-15` (Nauru 3 GB/15 d) | **None** | `https://esimprove.com/plans/esim-nz-1-7` (New Zealand 1 GB/7 d) | 2026-11-30 |
| `https://esimprove.com/ar/plans/esim-gy-10-daily` (Guyana 10 GB/day) | **None** | `https://esimprove.com/ar/plans/esim-ch-1-7` (Switzerland 1 GB/7 d) | 2026-11-30 |

Both selected canonicals are in the **same locale** as the inspected page. Google is not treating the Arabic page as a translation of the English page; it is treating two different Arabic plan pages as interchangeable.

Note also that GSC recorded **User-declared canonical: None** on both — despite the live build returning a self-referencing `<link rel="canonical">` in the initial HTML today (see F5). At the same time the property reports only **1** URL under *Duplicate, Google chose different canonical than user*, which is consistent with Google having seen almost no declared canonicals in the 2026-11-28/30 crawls. Either the canonical tags landed after those crawls or Google did not ingest them; a re-crawl is required before the bucket can be re-judged.

#### F5. Current live canonical/robots state (Googlebot user agent, 2026-12-03)

36 URLs sampled across the export (30 evenly spaced rows plus 6 targeted cases):

| Result | Count |
|---|---:|
| HTTP 200 | 36 / 36 |
| Self-referencing canonical | 35 / 36 |
| Canonical to base listing (`/fr/plans?destination=…` → `/fr/plans`) | 1 / 36 |
| `index, follow` | 36 / 36 |

So the *current* markup cannot reproduce the bucket. The bucket is a crawl-time artefact plus a content-similarity problem, not a missing-tag problem in today's build.

#### F6. Why the plan pages collapse together

Rendered main-content comparison (6-gram Jaccard, 2026-12-03):

| Pair | Words | Shared 6-grams | Jaccard |
|---|---|---:|---:|
| Nauru 3 GB/15 d vs New Zealand 1 GB/7 d | 293 / 367 | 137 | 0.268 |
| Nauru 3 GB/15 d vs Guyana 10 GB/day | 293 / 295 | 145 | 0.335 |
| Nauru destination vs New Zealand destination | 502 / 714 | 157 | 0.175 |
| Nauru destination EN vs AR | 502 / 487 | 57 | 0.067 |

A plan page is ~293–367 words, of which roughly a third of all 6-word sequences are boilerplate shared with any other plan. The only differentiating facts are country, data amount, validity and price. That is below the uniqueness bar Google applies to a 3,436-page programmatic catalogue, which is why it elects one representative per locale.

#### F7. Per-group decision matrix

| # | Group | In export | Evidence | Decision | Why not canonical → English |
|---|---|---:|---|---|---|
| 1 | Localized **plan** pages (ar/fr/es) | 574 | English H1/product data under translated chrome; Google chose a *same-locale* plan as canonical | **`noindex, follow` now; drop from hreflang and sitemap; re-index only after product data is translated and each page carries unique value** | Locale is not the discriminator; Google already pairs them within the locale. Pointing them at English would discard genuine ar/fr/es queries and still leave the near-duplicate cluster intact |
| 2 | English **plan** pages | 318 | 293–367 words, ~30% shared 6-grams, 20 routing variants | **Keep only plans that pass a uniqueness bar; merge routing variants; merge thin pages into the destination page (301) or `noindex`** | They already are the English URL — canonicalising to English is a no-op |
| 3 | Localized **destination** pages | 72 | 487–714 rendered words; H1/FAQ translated; body sentence still English ("eSIM data plans for Nauru.") | **Keep `index, follow`, self-canonical; finish the body translation; do not canonicalise to English** | These pages carry real translated headings and FAQs; canonicalising would throw away the only genuinely localized content on the site |
| 4 | English **destination** pages | 32 | 502–714 words, real price/data/network facts | **Keep indexable; add country-specific sections for thin destinations; investigate the 32 individually** | n/a |
| 5 | Filtered listing URLs (`/fr/plans?destination=…`) | 4 | Canonical already → `/fr/plans` | **`noindex, follow` on filtered/sorted views; stop linking to crawlable filter URLs** | Not a locale issue; canonical is already correct and the page should not rank |
| 6 | Routing variants (`-iij`, `-nonhkip`, `-nonhk`) | 20 | Same country/data/validity, different upstream route | **Consolidate to one canonical product page or model as `ProductGroup` variants** | n/a |
| 7 | Localized **blog** URLs | 0 | Already `noindex, follow` + canonical → English (8 noindex URLs in GSC) | **Keep as-is** | Already the correct pattern for English-only editorial content |

*Row 6 is a subset of rows 1–2 (20 of the 892 plan URLs), so the rows do not sum to 1,000.*

**Explicitly rejected:** mass-canonicalising all 11,136 localized catalog URLs to English. The data shows Google is not merging locales — it is merging products within a locale — and the destination pages contain real translation that would be discarded. **Also rejected:** `noindex`-ing all localized pages as a blanket policy; groups 3 and 7 do not justify it.

#### F8. What this means for the pending branch

The uncommitted GEO/SEO work does **not** change any of the above:

- `lib/i18n/metadata.ts` still emits a self-canonical plus five-language hreflang for every localized page.
- `lib/sitemap.ts` still advertises all 3,712 × 5 alternates (18,560 `xhtml:link` entries), which is what feeds Google the duplicate surface.
- `app/plans/[slug]/page.tsx` still renders the same 293–367-word template for every plan; `lib/catalog-duplicates.ts` (Jaccard ≥ 0.6) exists but is not wired into indexing decisions.

Deploying the branch will fix `/search`, `/privacy/request`, sitemap `lastmod`, Organization JSON-LD and plan FAQ schema — but it will **not** reduce the 1,062 by itself. A per-group robots/sitemap policy is still required.

---

## Part 2: Bing Webmaster Tools

### A. Site Registration & Verification

- **Site**: `esimprove.com` — already added to Bing Webmaster Tools ✅
- **Data status**: "Being processed — check back in 48 hours"

---

### B. Sitemaps

| Action | Result |
|---|---|
| Pre-audit state | No sitemaps submitted (0 known sitemaps) |
| Sitemap submitted | `https://esimprove.com/sitemap.xml` on 2026-12-03 |
| Current status | **Processing** |

Submission confirmed: Bing Sitemaps now shows 1 Known sitemap, 0 errors, 0 warnings, 0 URLs discovered (pending processing).

---

### C. IndexNow

**Status: ❌ Not configured** — Bing shows the "Get Started" landing page.

**What's needed:**
1. Generate an IndexNow API key
2. Serve the key at `https://esimprove.com/{key}.txt` (the Next.js route `/indexnow-key.txt` is already set up, served from `INDEXNOW_KEY` env var)
3. Set `INDEXNOW_KEY` environment variable in production

**Action required:** Set `INDEXNOW_KEY` env var in Netlify/production environment. The key can be any UUID or random hex string. Once set, navigate to Bing IndexNow → Get Started to register.

---

### D. Search Performance

**Status:** "Please check back in 48 hours while we prepare the data for your site"

No historical Bing search performance data yet available. Check again after 2026-12-05.

---

### E. AI Performance (Copilot Citations)

**Period:** Sep 3 – Dec 2, 2026 (90 days)

| Metric | Value |
|---|---|
| Total Citations | **0** |
| Avg. Cited Pages | **0** |

Baseline: `esimprove.com` has not been cited in Microsoft Copilot or partner AI responses during this period. This is the starting point to measure against after content and schema improvements are deployed.

---

### F. Site Scan

**Status:** ✅ **Initiated 2026-12-04** — scan "ESIMPROVE Full Scan 2026-12-04" is **Queued** in Bing Webmaster Tools.

| Field | Value |
|---|---|
| Scan name | ESIMPROVE Full Scan 2026-12-04 |
| URL | `https://esimprove.com/` |
| Scope | Website |
| Page limit | 1,000 pages |
| Status | Queued (as of 2026-12-04) |

Results will appear in Bing → Site Scan within a few hours. Navigate to the Site Scan page to review errors and warnings once complete.

---

## Part 3: AI Crawler Verification

Confirmed from live site (previous session):

```
robots.txt allows:
  OAI-SearchBot, ChatGPT-User, GPTBot     ✅ OpenAI
  Claude-SearchBot, Claude-User, ClaudeBot ✅ Anthropic
  PerplexityBot                             ✅ Perplexity
  Googlebot, Bingbot                        ✅ Google/Bing
  CCBot, Google-Extended, Applebot-Extended ✅ Additional
  Meta-ExternalAgent, MistralAI-User        ✅ Additional

llms.txt:          ✅ Serving at /llms.txt
llms-full.txt:     ✅ Serving at /llms-full.txt
x-robots-tag:      noindex (correct — these are AI-readable, not search-indexed)
```

---

## Part 4: Consolidated Issue List

### Critical — requires action before or immediately after deployment

| # | Issue | Location | Root cause |
|---|---|---|---|
| C1 | `/search` page is `index, follow` live | Live site | Fix implemented locally but not deployed |
| C2 | 1,062 pages "Duplicate without user-selected canonical" | GSC Indexing | Not a canonical-tag bug in the current build (35/36 sampled URLs are self-canonical). Root cause is near-duplicate plan pages across all four locales; Google elects a same-locale plan as canonical. Needs the per-group policy in Part 1F, not a localised→English canonical switch |
| C3 | Merchant listings: Missing "image" on all plan pages | Plan pages in GSC | No product image asset exists; requires design work |
| C4 | Plan pages are ~90% of the duplicate bucket and the branch adds no differentiation | `app/plans/[slug]/page.tsx` | Template content is 293–367 words with ~30% shared 6-grams; only country/data/validity/price differ |

### High — GSC account cleanup

| # | Issue | Location | Action |
|---|---|---|---|
| ~~H1~~ | ~~Blog post URL submitted as sitemap~~ | GSC → Sitemaps | ✅ **Removed 2026-12-03** |

### Medium — requires investigation or env var

| # | Issue | Location | Action |
|---|---|---|---|
| M1 | IndexNow not configured | Bing Webmaster | Set `INDEXNOW_KEY` env var in production |
| M2 | Localized blog posts appear noindex'd | GSC Noindex (8) | Verify: are `fr/blog/...` and `es/blog/...` posts intentionally noindex'd? |
| M3 | 66 pages "Crawled — currently not indexed" | GSC Indexing | Inspect sample URLs — likely thin/duplicate content |
| ~~M4~~ | ~~Bing Site Scan not run~~ | Bing | ✅ **Scan queued 2026-12-04** — results available in Bing Webmaster Tools within hours |

### Low — ongoing monitoring

| # | Item | Notes |
|---|---|---|
| L1 | 1,601 "Discovered — not indexed" | Google queue; will improve post-deployment |
| L2 | 0 Bing AI citations | Baseline — monitor monthly |
| L3 | 2 GSC search clicks, 1,320 impressions | Early-stage baseline — monitor after deployment |
| L4 | Bing Search Performance data pending | Check after 2026-12-05 |

---

## Part 5: Next Steps

### Immediate (this sprint)

1. **Deploy GEO/SEO changes** (`feat/nodereal-crypto-checkout` branch) — fixes C1, the sitemap `lastmod` instability, Organization JSON-LD and plan FAQ schema. It does **not** fix C2/C4.
2. ~~**Remove bad sitemap in GSC** (H1)~~ — ✅ Done 2026-12-03
3. **Implement the Part 1F policy before the next crawl wave** — localized plan `noindex` + hreflang/sitemap removal, routing-variant consolidation, filtered-listing `noindex`.

### Before next deployment

4. **Set `INDEXNOW_KEY` env var** in Netlify/production (M1) — generates a UUID, adds to env
5. **Investigate localized blog post noindex** (M2) — check `app/blog/[slug]/page.tsx` for locale-specific noindex logic
6. **Design product image asset** (C3) — needed for Merchant listings; at minimum a generic eSIM card image for use as Product `image` in JSON-LD and OG tag
7. **Add a uniqueness gate for plan pages** (C4) — reuse `detectDuplicatePlans()` (Jaccard ≥ 0.6) to exclude or merge pages that fail the bar

### After deployment

8. **Request re-crawl** via GSC URL inspection → "Request indexing" on key pages after deployment
9. ~~**Run Bing Site Scan** (M4)~~ — ✅ Done 2026-12-04; check results at Bing → Site Scan
10. **Configure IndexNow** via Bing portal once key is set
11. **Re-export the duplicate bucket 2–4 weeks after the crawl wave** — judge it against Part 1F, not against the current 1,062
12. **Re-check in 2 weeks** — GSC impressions, clicks, Bing data availability

---

## Notes

- Nothing committed, pushed, or deployed as a result of this audit session. Production changes made: (1) `sitemap.xml` submitted to Bing Webmaster Tools; (2) bad blog post sitemap entry removed from GSC.
- The GSC duplicate drilldown was exported on 2026-12-03 (`esimprove.com-Coverage-Drilldown-2026-12-03.zip`, 1,000 rows). No GSC property settings, sitemaps, or URLs were modified during the forensic analysis.
- GSC ownership was already verified before this session.
- All issues above refer to the live site at `https://esimprove.com` as of 2026-12-03. The live build is older than the local branch; where behaviour differs, the difference is called out explicitly.
