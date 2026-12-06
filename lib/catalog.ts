import { and, asc, desc, eq, gte, ilike, lte, max, or, sql, type SQL } from "drizzle-orm";
import { revalidateTag, unstable_cache } from "next/cache";
import { cache as requestCache } from "react";
import { getDb, type Database } from "@/lib/db/client";
import { destinations, plans, regions, supplierConnections } from "@/lib/db/schema";
import { isCountryCode, normalizeCoverage } from "@/lib/flags";
import { UNLIMITED_DATA_MB } from "@/lib/money";

/*
 * Storefront catalog reads.
 *
 * Database network transfer is a metered resource (Neon Free: 5 GB/month), and
 * crawlers request thousands of catalog pages. So these reads:
 * - never transfer `plans.supplier_metadata` (the raw supplier JSON); only its
 *   `countries` list is selected, and only where it is used;
 * - aggregate (counts, minimum prices) and filter in SQL, not in JavaScript;
 * - are cached across requests (see `cachedCatalogRead`) and invalidated with
 *   `invalidateCatalogCache()` whenever the catalog changes.
 * Checkout and cart never use these functions: they read fresh prices.
 */

export interface RegionSummary {
  id: string;
  slug: string;
  name: string;
  description: string;
  accent: string;
  sortOrder: number;
  destinationCount: number;
  planCount: number;
  fromPriceMinor: number | null;
}

export interface DestinationSummary {
  id: string;
  slug: string;
  countryCode: string;
  name: string;
  summary: string;
  description: string;
  popular: boolean;
  regionId: string;
  regionName: string;
  regionSlug: string;
  accent: string;
  planCount: number;
  fromPriceMinor: number | null;
  /** ISO codes covered by a multi-country destination's plans (empty for single countries). */
  coverage?: string[];
}

export interface PlanSummary {
  id: string;
  slug: string;
  name: string;
  destinationId: string;
  destinationName: string;
  destinationSlug: string;
  countryCode: string;
  regionName: string;
  regionSlug: string;
  accent: string;
  supplierKey: string;
  supplierProductId: string;
  dataMb: number;
  validityDays: number;
  costMinor: number;
  markupBps: number;
  priceMinor: number;
  currency: string;
  taxBps: number;
  coverageSummary: string;
  networkSummary: string;
  description: string;
  features: string[];
  status: string;
  isDemo: boolean;
  /** ISO codes the supplier lists for this package (empty for single-country plans). */
  coverage?: string[];
}

export const PLAN_SORTS = ["price_asc", "price_desc", "data_desc", "value_asc", "newest"] as const;
export type PlanSort = (typeof PLAN_SORTS)[number];

export function parsePlanSort(value: string | undefined): PlanSort {
  return PLAN_SORTS.includes(value as PlanSort) ? (value as PlanSort) : "price_asc";
}

export interface PlanFilters {
  q?: string;
  destination?: string;
  region?: string;
  maxPrice?: number;
  minDataMb?: number;
  minValidityDays?: number;
  sort?: PlanSort;
  limit?: number;
}

// ---------------------------------------------------------------------------
// Cross-request cache
// ---------------------------------------------------------------------------

/** Cache tag shared by every storefront catalog read. */
export const CATALOG_CACHE_TAG = "catalog";
/** Upper bound on staleness; catalog changes also invalidate the tag. */
const CATALOG_REVALIDATE_SECONDS = 6 * 60 * 60;

function catalogCacheEnabled(): boolean {
  // Tests pass their own database handles; they must always read directly.
  if (process.env.VITEST || process.env.NODE_ENV === "test") return false;
  return (process.env.CATALOG_CACHE ?? "on").trim().toLowerCase() !== "off";
}

/**
 * Wraps a read so that, inside a Next.js request, its JSON-serialisable result
 * is cached across requests and instances (Next.js data cache). The cached
 * variant reads the application database (`getDb()`), which is the handle every
 * storefront caller passes. Outside Next.js (scripts) or in tests, the read
 * runs directly against the given handle.
 */
function cachedCatalogRead<A extends unknown[], R>(
  name: string,
  read: (db: Database, ...args: A) => Promise<R>,
): (db: Database, ...args: A) => Promise<R> {
  // Created on first cached use, so importing this module never requires the
  // Next.js cache (tests mock next/cache).
  let cached: ((...args: A) => Promise<R>) | undefined;
  return async (db: Database, ...args: A): Promise<R> => {
    if (!catalogCacheEnabled()) return read(db, ...args);
    cached ??= unstable_cache(async (...cacheArgs: A) => read(await getDb(), ...cacheArgs), ["catalog-v2", name], {
      tags: [CATALOG_CACHE_TAG],
      revalidate: CATALOG_REVALIDATE_SECONDS,
    });
    try {
      return await cached(...args);
    } catch (error) {
      // No Next.js cache in this context (for example a CLI script).
      if (error instanceof Error && error.message.includes("incrementalCache missing")) return read(db, ...args);
      throw error;
    }
  };
}

/**
 * Marks every cached catalog read stale. Call after the catalog changes (admin
 * edits, supplier catalog sync). Safe to call outside Next.js, where there is
 * no cache to invalidate.
 */
export function invalidateCatalogCache(): void {
  try {
    revalidateTag(CATALOG_CACHE_TAG, { expire: 0 });
  } catch {
    // Not inside a Next.js server context (scripts, tests): nothing is cached.
  }
}

// ---------------------------------------------------------------------------
// Plans
// ---------------------------------------------------------------------------

/** Storefront plan columns. Only `countries` is read from supplier_metadata. */
const planSelection = {
  id: plans.id,
  slug: plans.slug,
  name: plans.name,
  destinationId: plans.destinationId,
  destinationName: destinations.name,
  destinationSlug: destinations.slug,
  countryCode: destinations.countryCode,
  regionName: regions.name,
  regionSlug: regions.slug,
  accent: regions.accent,
  supplierKey: plans.supplierKey,
  supplierProductId: plans.supplierProductId,
  dataMb: plans.dataMb,
  validityDays: plans.validityDays,
  costMinor: plans.costMinor,
  markupBps: plans.markupBps,
  priceMinor: plans.priceMinor,
  currency: plans.currency,
  taxBps: plans.taxBps,
  coverageSummary: plans.coverageSummary,
  networkSummary: plans.networkSummary,
  description: plans.description,
  features: plans.features,
  status: plans.status,
  isDemo: plans.isDemo,
  countries: sql<unknown>`${plans.supplierMetadata} -> 'countries'`,
};

function selectPlans(db: Database) {
  return db
    .select(planSelection)
    .from(plans)
    .innerJoin(destinations, eq(plans.destinationId, destinations.id))
    .innerJoin(regions, eq(destinations.regionId, regions.id));
}

/**
 * Strip supplier/network noise that is not useful to customers in plan titles.
 * - FUP speed suffixes: "Japan 3GB 30Days FUP1Mbps" → "Japan 3GB 30Days"
 *   (the features array already explains FUP conditions)
 */
function cleanPlanDisplayName(name: string): string {
  return name
    .replace(/\s+FUP\d+(?:\.\d+)?Mbps?/gi, "")
    .trim();
}

function toPlanSummary(row: Omit<PlanSummary, "coverage"> & { countries: unknown }): PlanSummary {
  const { countries, ...plan } = row;
  return {
    ...plan,
    name: cleanPlanDisplayName(plan.name),
    costMinor: Number(plan.costMinor),
    priceMinor: Number(plan.priceMinor),
    coverage: normalizeCoverage(countries),
  };
}

async function planRows(db: Database, conditions: SQL[] = [], filters: PlanFilters = {}) {
  const where = conditions.length > 0 ? and(...conditions) : undefined;
  let query = selectPlans(db).$dynamic();

  if (where) query = query.where(where);

  switch (filters.sort) {
    case "price_desc":
      query = query.orderBy(desc(plans.priceMinor));
      break;
    case "data_desc":
      query = query.orderBy(desc(plans.dataMb), asc(plans.priceMinor));
      break;
    case "value_asc":
      // Cheapest per GB first; unlimited plans have no meaningful per-GB price.
      query = query.orderBy(
        sql`case when ${plans.dataMb} >= ${UNLIMITED_DATA_MB} then 1 else 0 end`,
        sql`${plans.priceMinor}::numeric / nullif(${plans.dataMb}, 0) asc nulls last`,
        asc(plans.priceMinor),
      );
      break;
    case "newest":
      query = query.orderBy(desc(plans.createdAt));
      break;
    default:
      query = query.orderBy(asc(plans.priceMinor));
  }

  const rows = await query.limit(filters.limit ?? 60);
  return rows.map(toPlanSummary);
}

// ---------------------------------------------------------------------------
// Regions and destinations
// ---------------------------------------------------------------------------

interface PublishedPlanStat {
  destinationId: string;
  count: number;
  min: number;
}

/** Published plan count and lowest price per destination, aggregated in SQL. */
async function readPublishedPlanStats(db: Database): Promise<PublishedPlanStat[]> {
  const rows = await db
    .select({
      destinationId: plans.destinationId,
      count: sql<number>`count(*)::int`,
      min: sql<number>`min(${plans.priceMinor})::bigint`,
    })
    .from(plans)
    .where(eq(plans.status, "published"))
    .groupBy(plans.destinationId);
  return rows.map((row) => ({
    destinationId: row.destinationId,
    count: Number(row.count),
    min: Number(row.min),
  }));
}

/**
 * Shared by the region and destination reads. Without this, a cold homepage
 * or sitemap request ran the same aggregate twice.
 */
const getPublishedPlanStats = cachedCatalogRead("published-plan-stats", readPublishedPlanStats);

/**
 * Request-level memoisation matters here: Next.js skips cache reads for an
 * `unstable_cache` nested inside another one, so without this a cold homepage
 * ran the aggregate once for regions and again for destinations.
 */
const publishedPlanStats = requestCache(
  async (db: Database): Promise<Map<string, { count: number; min: number }>> => {
    const rows = await getPublishedPlanStats(db);
    return new Map(rows.map((row) => [row.destinationId, { count: row.count, min: row.min }]));
  },
);

async function readRegions(db: Database): Promise<RegionSummary[]> {
  const [regionRows, destinationRows, stats] = await Promise.all([
    db
      .select({
        id: regions.id,
        slug: regions.slug,
        name: regions.name,
        description: regions.description,
        accent: regions.accent,
        sortOrder: regions.sortOrder,
      })
      .from(regions)
      .orderBy(asc(regions.sortOrder)),
    db.select({ id: destinations.id, regionId: destinations.regionId }).from(destinations),
    publishedPlanStats(db),
  ]);

  return regionRows.map((region) => {
    // Only destinations with at least one published plan count as visible.
    const visible = destinationRows.filter(
      (item) => item.regionId === region.id && stats.has(item.id),
    );
    let planCount = 0;
    let fromPriceMinor: number | null = null;
    for (const destination of visible) {
      const stat = stats.get(destination.id)!;
      planCount += stat.count;
      fromPriceMinor = fromPriceMinor === null ? stat.min : Math.min(fromPriceMinor, stat.min);
    }
    return {
      ...region,
      destinationCount: visible.length,
      planCount,
      fromPriceMinor,
    };
  });
}

export const getRegions = cachedCatalogRead("regions", readRegions);

/**
 * Countries covered by each multi-country destination: the union of
 * `supplier_metadata.countries` across its published plans. Only plans of
 * multi-country destinations are read (single countries have no coverage list),
 * and identical lists are de-duplicated in SQL.
 */
interface DestinationCoverage {
  destinationId: string;
  coverage: string[];
}

async function readCoverageByDestination(db: Database): Promise<DestinationCoverage[]> {
  const rows = await db
    .selectDistinct({
      destinationId: plans.destinationId,
      countryCode: destinations.countryCode,
      countries: sql<unknown>`${plans.supplierMetadata} -> 'countries'`,
    })
    .from(plans)
    .innerJoin(destinations, eq(plans.destinationId, destinations.id))
    .where(and(eq(plans.status, "published"), sql`upper(trim(${destinations.countryCode})) !~ '^[A-Z]{2}$'`));
  const coverage = new Map<string, Set<string>>();
  for (const row of rows) {
    if (isCountryCode(row.countryCode)) continue;
    const set = coverage.get(row.destinationId) ?? new Set<string>();
    for (const code of normalizeCoverage(row.countries)) set.add(code);
    coverage.set(row.destinationId, set);
  }
  return [...coverage].map(([destinationId, set]) => ({
    destinationId,
    coverage: [...set],
  }));
}

/**
 * Coverage is shared by every destination view, including each region-filtered
 * variant, so cache the array (not the Map) under the same catalog tag.
 */
const getCoverageByDestinationCached = cachedCatalogRead(
  "coverage-by-destination",
  readCoverageByDestination,
);

/** Per-request memoisation: the nested cached read above cannot dedupe itself. */
export const getCoverageByDestination = requestCache(
  async (db: Database): Promise<Map<string, string[]>> => {
    const rows = await getCoverageByDestinationCached(db);
    return new Map(rows.map((row) => [row.destinationId, row.coverage]));
  },
);

async function readDestinations(
  db: Database,
  options: { popular?: boolean; regionSlug?: string } = {},
): Promise<DestinationSummary[]> {
  const conditions: SQL[] = [];
  if (options.popular) conditions.push(eq(destinations.popular, true));
  if (options.regionSlug) conditions.push(eq(regions.slug, options.regionSlug));
  const [destinationRows, stats, coverage] = await Promise.all([
    db
      .select({
        id: destinations.id,
        slug: destinations.slug,
        countryCode: destinations.countryCode,
        name: destinations.name,
        summary: destinations.summary,
        description: destinations.description,
        popular: destinations.popular,
        regionId: destinations.regionId,
        regionName: regions.name,
        regionSlug: regions.slug,
        accent: regions.accent,
      })
      .from(destinations)
      .innerJoin(regions, eq(destinations.regionId, regions.id))
      .where(conditions.length > 0 ? and(...conditions) : undefined)
      .orderBy(asc(regions.sortOrder), asc(destinations.name)),
    publishedPlanStats(db),
    getCoverageByDestination(db),
  ]);

  return destinationRows
    // Destinations without a published plan (for example demo-only entries
    // hidden after a real catalog import) are not shown to customers.
    .filter((row) => stats.has(row.id))
    .map((row) => {
      const stat = stats.get(row.id)!;
      return {
        ...row,
        planCount: stat.count,
        fromPriceMinor: stat.min,
        coverage: coverage.get(row.id) ?? [],
      };
    });
}

const getDestinationsCached = cachedCatalogRead("destinations", readDestinations);

/**
 * Storefront destinations. A region slug from a query string is deliberately
 * read directly: it is visitor-controlled, so making it a cache key would let
 * arbitrary requests create entries. Server code that already has a region row
 * uses `getDestinationsForRegion`, whose key is bounded by the catalogue.
 */
export function getDestinations(
  db: Database,
  options: { popular?: boolean; regionSlug?: string } = {},
): Promise<DestinationSummary[]> {
  if (options.regionSlug) return readDestinations(db, options);
  return getDestinationsCached(db, { popular: options.popular === true });
}

/** Region-filtered destinations keyed by a region slug read from the database. */
export function getDestinationsForRegion(
  db: Database,
  regionSlug: string,
): Promise<DestinationSummary[]> {
  return getDestinationsCached(db, { regionSlug });
}

/**
 * Per-request memoisation for URL slugs. The slug is not a cross-request cache
 * key (that would be unbounded), but metadata and the page body both need the
 * same row in one request.
 */
async function readDestinationBySlug(db: Database, slug: string) {
  const rows = await db
    .select({ destination: destinations, region: regions })
    .from(destinations)
    .innerJoin(regions, eq(destinations.regionId, regions.id))
    .where(eq(destinations.slug, slug))
    .limit(1);
  return rows[0] ?? null;
}

export const getDestinationBySlug = requestCache(readDestinationBySlug);

async function readRegionBySlug(db: Database, slug: string) {
  const rows = await db.select().from(regions).where(eq(regions.slug, slug)).limit(1);
  return rows[0] ?? null;
}

export const getRegionBySlug = requestCache(readRegionBySlug);

async function readPlans(db: Database, filters: PlanFilters = {}): Promise<PlanSummary[]> {
  const conditions: SQL[] = [eq(plans.status, "published")];
  if (filters.q?.trim()) {
    const q = `%${filters.q.trim()}%`;
    conditions.push(
      or(
        ilike(plans.name, q),
        ilike(plans.description, q),
        ilike(destinations.name, q),
        ilike(regions.name, q),
      )!,
    );
  }
  if (filters.destination) conditions.push(eq(destinations.slug, filters.destination));
  if (filters.region) conditions.push(eq(regions.slug, filters.region));
  if (filters.maxPrice && Number.isFinite(filters.maxPrice)) {
    conditions.push(lte(plans.priceMinor, Math.round(filters.maxPrice * 100)));
  }
  if (filters.minDataMb) conditions.push(gte(plans.dataMb, filters.minDataMb));
  if (filters.minValidityDays) conditions.push(gte(plans.validityDays, filters.minValidityDays));
  return planRows(db, conditions, filters);
}

const getPlansCached = cachedCatalogRead("plans", readPlans);

const CACHEABLE_SORTS = new Set<PlanFilters["sort"]>([
  undefined,
  "price_asc",
  "price_desc",
  "data_desc",
  "value_asc",
  "newest",
]);

/**
 * Only the storefront's own page sizes are cacheable. A caller-supplied limit
 * must not become an unlimited cache key; other limits still read correctly,
 * just without the cross-request cache.
 */
const CACHEABLE_PLAN_LIMITS = new Set([60, 500]);

function cacheablePlanFilters(filters: PlanFilters): PlanFilters | null {
  if (filters.q?.trim()) return null;
  if (filters.maxPrice !== undefined) return null;
  if (filters.minDataMb !== undefined) return null;
  if (filters.minValidityDays !== undefined) return null;
  if (filters.destination || filters.region) return null;
  if (!CACHEABLE_SORTS.has(filters.sort)) return null;
  const limit = filters.limit ?? 60;
  if (!CACHEABLE_PLAN_LIMITS.has(limit)) return null;
  // Normalise defaults so `/plans` and the homepage share one predictable key.
  return { sort: filters.sort ?? "price_asc", limit };
}

/**
 * Published plans matching the filters. Only unfiltered listings with a known
 * sort and page size are cached; any visitor-supplied filter (search text,
 * price, data, validity, destination, region) is read directly, so visitors
 * cannot create unbounded cache entries. Filtered reads are small (no supplier
 * JSON) and preserve the exact SQL filtering and ordering.
 */
export function getPlans(db: Database, filters: PlanFilters = {}): Promise<PlanSummary[]> {
  const cacheable = cacheablePlanFilters(filters);
  return cacheable ? getPlansCached(db, cacheable) : readPlans(db, filters);
}

/**
 * Every published plan, read directly (not cached: the result is larger than
 * a data-cache entry may be). Use only behind an output-level cache, such as
 * the llms.txt routes.
 */
export function getAllPublishedPlansUncached(db: Database): Promise<PlanSummary[]> {
  return readPlans(db, { limit: 20_000 });
}

async function readFeaturedPlans(db: Database, limit = 6): Promise<PlanSummary[]> {
  const rows = await selectPlans(db)
    .where(and(eq(plans.status, "published"), eq(destinations.popular, true)))
    .orderBy(asc(plans.priceMinor))
    .limit(limit);
  return rows.map(toPlanSummary);
}

const getFeaturedPlansCached = cachedCatalogRead("featured-plans", readFeaturedPlans);
const FEATURED_PLANS_CACHE_LIMIT = 6;

export function getFeaturedPlans(db: Database, limit = FEATURED_PLANS_CACHE_LIMIT): Promise<PlanSummary[]> {
  // A caller-supplied limit must not become an unbounded cache key.
  return limit === FEATURED_PLANS_CACHE_LIMIT
    ? getFeaturedPlansCached(db, FEATURED_PLANS_CACHE_LIMIT)
    : readFeaturedPlans(db, limit);
}

async function readPlanBySlug(db: Database, slug: string): Promise<PlanSummary | null> {
  const rows = await selectPlans(db).where(eq(plans.slug, slug)).limit(1);
  const row = rows[0];
  return row ? toPlanSummary(row) : null;
}

/**
 * One plan by slug. Not cached across requests: the slug comes from the URL
 * (unbounded keys). Per-request memoisation lets metadata and the page body
 * reuse the same row, and supplier JSON is never transferred.
 */
export const getPlanBySlug = requestCache(readPlanBySlug);

async function readPlansForDestination(db: Database, destinationId: string): Promise<PlanSummary[]> {
  const rows = await selectPlans(db)
    .where(and(eq(plans.destinationId, destinationId), eq(plans.status, "published")))
    .orderBy(asc(plans.priceMinor));
  return rows.map(toPlanSummary);
}

/**
 * Per-request memoisation also covers the destination page, whose metadata and
 * body both read the same destination's plans (a cold cache would otherwise run
 * the query twice).
 */
export const getPlansForDestination = requestCache(
  cachedCatalogRead("plans-for-destination", readPlansForDestination),
);

async function readPlanPriceRange(db: Database): Promise<{ min: number; max: number }> {
  const rows = await db
    .select({
      count: sql<number>`count(*)::int`,
      min: sql<number>`min(${plans.priceMinor})::bigint`,
      max: sql<number>`max(${plans.priceMinor})::bigint`,
    })
    .from(plans)
    .where(eq(plans.status, "published"));
  const row = rows[0];
  if (!row || Number(row.count) === 0) return { min: 0, max: 0 };
  return { min: Number(row.min), max: Number(row.max) };
}

export const getPlanPriceRange = cachedCatalogRead("plan-price-range", readPlanPriceRange);

/** Slugs of every published plan, for the sitemap (a few bytes per plan). */
async function readPublishedPlanSlugs(db: Database): Promise<string[]> {
  const rows = await db
    .select({ slug: plans.slug })
    .from(plans)
    .where(eq(plans.status, "published"))
    .orderBy(asc(plans.priceMinor));
  return rows.map((row) => row.slug);
}

export const getPublishedPlanSlugs = cachedCatalogRead("published-plan-slugs", readPublishedPlanSlugs);

export interface CoveringPlanGroup {
  destinationSlug: string;
  destinationName: string;
  planCount: number;
  fromPriceMinor: number;
}

/**
 * Multi-country plans (sold under another destination, e.g. "Europe") whose
 * coverage list includes this country. Coverage comes from the supplier's
 * country list stored with each plan.
 */
async function readMultiCountryPlansCovering(
  db: Database,
  code: string,
  excludeDestinationId: string,
): Promise<CoveringPlanGroup[]> {
  const rows = await db
    .select({
      destinationSlug: destinations.slug,
      destinationName: destinations.name,
      planCount: sql<number>`count(*)::int`,
      fromPriceMinor: sql<number>`min(${plans.priceMinor})::bigint`,
    })
    .from(plans)
    .innerJoin(destinations, eq(plans.destinationId, destinations.id))
    .where(
      and(
        eq(plans.status, "published"),
        sql`${plans.destinationId} <> ${excludeDestinationId}`,
        sql`(${plans.supplierMetadata} -> 'countries') @> ${JSON.stringify([code])}::jsonb`,
      ),
    )
    .groupBy(destinations.slug, destinations.name)
    .orderBy(sql`min(${plans.priceMinor})`);
  return rows.map((row) => ({ ...row, planCount: Number(row.planCount), fromPriceMinor: Number(row.fromPriceMinor) }));
}

const getMultiCountryPlansCoveringCached = cachedCatalogRead(
  "multi-country-covering",
  readMultiCountryPlansCovering,
);

/**
 * Returns the timestamp of the most recent supplier catalog synchronization,
 * or null when the timestamp is unavailable (DB error, no syncs recorded).
 * Callers must NOT substitute a hardcoded date for a null return: an absent
 * lastModified is more honest than a date that does not reflect a real sync.
 */
export async function getCatalogSyncTimestamp(db: Database): Promise<Date | null> {
  try {
    const rows = await db
      .select({ ts: max(supplierConnections.lastSyncAt) })
      .from(supplierConnections);
    const ts = rows[0]?.ts;
    if (ts) return new Date(ts);
  } catch {
    // DB unavailable during build or in tests.
  }
  return null;
}

/**
 * Multi-country plans covering a country. The country code is normalised and
 * validated before it becomes part of a cache key, so malformed query values
 * cannot create entries.
 */
export function getMultiCountryPlansCovering(
  db: Database,
  countryCode: string,
  excludeDestinationId: string,
): Promise<CoveringPlanGroup[]> {
  const code = countryCode.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) return Promise.resolve([]);
  return getMultiCountryPlansCoveringCached(db, code, excludeDestinationId);
}
