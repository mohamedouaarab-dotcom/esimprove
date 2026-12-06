import type { MetadataRoute } from "next";
import { and, eq, isNotNull, lte, sql } from "drizzle-orm";
import type { Database } from "@/lib/db/client";
import {
  blogArticles,
  blogArticleTags,
  blogCategories,
  blogTags,
  destinations as destinationsTable,
  plans,
} from "@/lib/db/schema";
import { getCatalogSyncTimestamp, getDestinations, getRegions } from "@/lib/catalog";
import { loadSeoSettings } from "@/lib/seo";
import { siteUrl } from "@/lib/config";
import { absoluteLocalizedUrl, languageAlternates } from "@/lib/i18n/config";
import { guides } from "@/lib/guides";
import { EDITORIAL_ARTICLES, EDITORIAL_CATEGORIES, MIN_INDEXABLE_CATEGORY_ARTICLES } from "@/lib/editorial";

/** Blog content is English-only: no hreflang alternates (see lib/blog-seo.ts). */
function isBlogPath(path: string): boolean {
  return path === "/blog" || path.startsWith("/blog/");
}

/**
 * Indexable static routes. Keep this list in sync with real page routes under
 * app/; `tests/sitemap-routes.test.ts` fails if a path has no route.
 */
export const SITEMAP_STATIC_PATHS = [
  "",
  "/destinations",
  "/regions",
  "/plans",
  "/about",
  "/contact",
  "/compatibility",
  "/guides",
  "/legal/terms",
  "/legal/privacy",
  "/legal/refunds",
  "/legal/payments",
  "/legal/esim-service",
  "/legal/notice",
  "/legal/cookies",
  "/legal/faq",
  "/legal/accessibility",
  "/blog",
] as const;

/** hreflang alternates for a path in every supported language (+ x-default). */
export function sitemapAlternates(path: string, base: string): { languages: Record<string, string> } {
  const languages: Record<string, string> = Object.fromEntries(
    languageAlternates.map((descriptor) => [descriptor.htmlLang, absoluteLocalizedUrl(path || "/", descriptor.code, base)]),
  );
  languages["x-default"] = absoluteLocalizedUrl(path || "/", "en", base);
  return { languages };
}

// Stable lastmod for pages whose content changes rarely (legal, about, etc.).
// Avoid "right now" so Google doesn't learn to ignore the date.
const STATIC_CONTENT_DATE = new Date("2026-01-01T00:00:00Z");

export async function buildSitemap(db: Database): Promise<MetadataRoute.Sitemap> {
  const [regions, destinations, settings, catalogLastMod] = await Promise.all([
    getRegions(db),
    getDestinations(db),
    loadSeoSettings(db),
    getCatalogSyncTimestamp(db),
  ]);
  const base = (settings.canonicalBase || siteUrl).replace(/\/+$/, "");

  const now = new Date();
  const staticPaths = SITEMAP_STATIC_PATHS;
  const latestEditorialUpdate = new Date(
    `${EDITORIAL_ARTICLES.map((article) => article.updatedAt).sort().at(-1)}T00:00:00Z`,
  );
  const editorialSlugs = new Set(EDITORIAL_ARTICLES.map((article) => article.slug));
  const editorialCategorySlugs = new Set(EDITORIAL_CATEGORIES.map((category) => category.slug));

  const [publishedArticles, categoriesWithArticles, tagsWithArticles, planUpdates] = await Promise.all([
    db
      .select({
        slug: blogArticles.slug,
        updatedAt: blogArticles.updatedAt,
      })
      .from(blogArticles)
      .where(
        and(
          eq(blogArticles.status, "published"),
          isNotNull(blogArticles.publishedAt),
          lte(blogArticles.publishedAt, now),
        ),
      ),
    db
      .select({
        slug: blogCategories.slug,
        lastUpdated: sql<string | Date | null>`max(${blogArticles.updatedAt})`,
      })
      .from(blogCategories)
      .innerJoin(
        blogArticles,
        and(
          eq(blogArticles.categoryId, blogCategories.id),
          eq(blogArticles.status, "published"),
          isNotNull(blogArticles.publishedAt),
          lte(blogArticles.publishedAt, now),
        ),
      )
      .groupBy(blogCategories.slug),
    db
      .select({
        slug: blogTags.slug,
        lastUpdated: sql<string | Date | null>`max(${blogArticles.updatedAt})`,
      })
      .from(blogTags)
      .innerJoin(blogArticleTags, eq(blogArticleTags.tagId, blogTags.id))
      .innerJoin(
        blogArticles,
        and(
          eq(blogArticleTags.articleId, blogArticles.id),
          eq(blogArticles.status, "published"),
          isNotNull(blogArticles.publishedAt),
          lte(blogArticles.publishedAt, now),
        ),
      )
      .groupBy(blogTags.slug),
    // Real last-modified date per destination: the newest published plan change.
    db
      .select({
        destinationId: plans.destinationId,
        regionId: destinationsTable.regionId,
        lastUpdated: sql<string | Date | null>`max(${plans.updatedAt})`,
      })
      .from(plans)
      .innerJoin(destinationsTable, eq(destinationsTable.id, plans.destinationId))
      .where(eq(plans.status, "published"))
      .groupBy(plans.destinationId, destinationsTable.regionId),
  ]);

  const destinationLastMod = new Map<string, Date>();
  const regionLastMod = new Map<string, Date>();
  for (const row of planUpdates) {
    if (!row.lastUpdated) continue;
    const date = new Date(row.lastUpdated);
    destinationLastMod.set(row.destinationId, date);
    const previous = regionLastMod.get(row.regionId);
    if (!previous || previous < date) regionLastMod.set(row.regionId, date);
  }
  const lastModOf = (date: Date | null | undefined) =>
    date ? { lastModified: date } : catalogLastMod ? { lastModified: catalogLastMod } : {};

  return [
    ...staticPaths.map((path) => ({
      url: `${base}${path}`,
      ...(isBlogPath(path) ? {} : { alternates: sitemapAlternates(path, base) }),
      lastModified:
        path === "/blog"
          ? latestEditorialUpdate
          : path === "" || path === "/destinations" || path === "/regions" || path === "/plans"
            ? (catalogLastMod ?? STATIC_CONTENT_DATE)
            : STATIC_CONTENT_DATE,
      changeFrequency: "weekly" as const,
      priority: path === "" ? 1 : 0.7,
    })),
    ...regions.map((region) => ({
      url: `${base}/regions/${region.slug}`,
      alternates: sitemapAlternates(`/regions/${region.slug}`, base),
      ...lastModOf(regionLastMod.get(region.id)),
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
    ...destinations.map((destination) => ({
      url: `${base}/destinations/${destination.slug}`,
      alternates: sitemapAlternates(`/destinations/${destination.slug}`, base),
      ...lastModOf(destinationLastMod.get(destination.id)),
      changeFrequency: "weekly" as const,
      priority: 0.8,
    })),
    // Plan pages (/plans/…) are excluded: 3,000+ near-duplicate product pages
    // dilute crawl budget away from the 245 destination pages that rank. They
    // are noindexed at the page level and kept out of the sitemap.
    ...guides.map((guide) => ({
      url: `${base}/guides/${guide.slug}`,
      alternates: sitemapAlternates(`/guides/${guide.slug}`, base),
      // Guides are static content; use a stable date rather than request time.
      lastModified: new Date("2026-10-01T00:00:00Z"),
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...EDITORIAL_ARTICLES.map((article) => ({
      url: `${base}/blog/${article.slug}`,
      lastModified: new Date(`${article.updatedAt}T00:00:00Z`),
      changeFrequency: "monthly" as const,
      priority: 0.7,
    })),
    // Matches the category page's robots rule: thin topics are noindex and left out.
    ...EDITORIAL_CATEGORIES.filter(
      (category) =>
        EDITORIAL_ARTICLES.filter((article) => article.category === category.slug).length >=
        MIN_INDEXABLE_CATEGORY_ARTICLES,
    ).map((category) => ({
      url: `${base}/blog/category/${category.slug}`,
      lastModified: new Date(
        `${EDITORIAL_ARTICLES.filter((article) => article.category === category.slug)
          .map((article) => article.updatedAt)
          .sort()
          .at(-1)}T00:00:00Z`,
      ),
      changeFrequency: "weekly" as const,
      priority: 0.5,
    })),
    ...publishedArticles.filter((article) => !editorialSlugs.has(article.slug)).map((article) => ({
      url: `${base}/blog/${article.slug}`,
      lastModified: article.updatedAt,
      changeFrequency: "monthly" as const,
      priority: 0.6,
    })),
    ...categoriesWithArticles.filter((category) => !editorialCategorySlugs.has(category.slug)).map((category) => ({
      url: `${base}/blog/category/${category.slug}`,
      ...(category.lastUpdated ? { lastModified: new Date(category.lastUpdated) } : {}),
      changeFrequency: "weekly" as const,
      priority: 0.5,
    })),
    ...tagsWithArticles.map((tag) => ({
      url: `${base}/blog/tag/${tag.slug}`,
      ...(tag.lastUpdated ? { lastModified: new Date(tag.lastUpdated) } : {}),
      changeFrequency: "weekly" as const,
      priority: 0.5,
    })),
  ];
}
