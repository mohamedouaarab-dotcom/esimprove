/**
 * Schema and SEO validation tests (Phase 2G).
 * Verifies JSON-LD structure, Organization @id references, Article metadata,
 * and that noindex pages are excluded from the sitemap.
 */
import { describe, expect, it } from "vitest";
import { buildArticleJsonLd, buildSiteJsonLd, type SeoSettings } from "@/lib/seo";
import { SITEMAP_STATIC_PATHS } from "@/lib/sitemap";
import { detectDuplicatePlans } from "@/lib/catalog-duplicates";

const BASE_SETTINGS: SeoSettings = {
  siteName: "Esimprove",
  homepageTitle: "Esimprove — Travel eSIM",
  homepageDescription: "Instant travel data with eSIMs.",
  titleTemplate: "{title} | {site_name}",
  canonicalBase: "https://esimprove.com",
  defaultOgImage: "",
  defaultOgTitle: "",
  defaultOgDescription: "",
  logoUrl: "",
  faviconUrl: "",
  organizationName: "Esimprove",
  organizationUrl: "https://esimprove.com",
  organizationSameAs: [],
  robotsDefault: "index, follow",
  indexDefault: true,
  gscVerificationToken: null,
  gscProperty: "",
  ga4MeasurementId: "",
  updatedAt: new Date("2026-11-01"),
};

describe("buildSiteJsonLd", () => {
  it("produces valid JSON", () => {
    const json = buildSiteJsonLd(BASE_SETTINGS);
    expect(() => JSON.parse(json)).not.toThrow();
  });

  it("includes @id for Organization with /#organization fragment", () => {
    const graph = JSON.parse(buildSiteJsonLd(BASE_SETTINGS))["@graph"] as Array<Record<string, unknown>>;
    const org = graph.find((n) => n["@type"] === "Organization");
    expect(org).toBeDefined();
    expect(String(org?.["@id"])).toMatch(/\/#organization$/);
  });

  it("includes @id for WebSite with /#website fragment", () => {
    const graph = JSON.parse(buildSiteJsonLd(BASE_SETTINGS))["@graph"] as Array<Record<string, unknown>>;
    const site = graph.find((n) => n["@type"] === "WebSite");
    expect(site).toBeDefined();
    expect(String(site?.["@id"])).toMatch(/\/#website$/);
  });

  it("WebSite publisher references Organization @id", () => {
    const graph = JSON.parse(buildSiteJsonLd(BASE_SETTINGS))["@graph"] as Array<Record<string, unknown>>;
    const site = graph.find((n) => n["@type"] === "WebSite") as Record<string, unknown> | undefined;
    const org = graph.find((n) => n["@type"] === "Organization");
    expect((site?.publisher as Record<string, unknown>)?.["@id"]).toBe(org?.["@id"]);
  });

  it("omits Organization entry when no org fields are set", () => {
    const noOrg: SeoSettings = {
      ...BASE_SETTINGS,
      organizationName: "",
      organizationUrl: "",
      organizationSameAs: [],
      logoUrl: "",
    };
    const graph = JSON.parse(buildSiteJsonLd(noOrg))["@graph"] as Array<Record<string, unknown>>;
    expect(graph.find((n) => n["@type"] === "Organization")).toBeUndefined();
  });

  it("does not include AggregateRating without review data", () => {
    const json = buildSiteJsonLd(BASE_SETTINGS);
    expect(json).not.toContain("AggregateRating");
  });
});

describe("buildArticleJsonLd", () => {
  const url = "https://esimprove.com/blog/japan-esim-guide";

  it("produces valid JSON with required fields", () => {
    const json = buildArticleJsonLd(BASE_SETTINGS, {
      title: "Japan eSIM Guide",
      description: "Best eSIM for Japan.",
      url,
    });
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed["@type"]).toBe("Article");
    expect(parsed.headline).toBe("Japan eSIM Guide");
  });

  it("includes @id anchored to the URL", () => {
    const json = buildArticleJsonLd(BASE_SETTINGS, { title: "T", description: "D", url });
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(String(parsed["@id"])).toContain(url);
  });

  it("includes inLanguage defaulting to en", () => {
    const json = buildArticleJsonLd(BASE_SETTINGS, { title: "T", description: "D", url });
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed.inLanguage).toBe("en");
  });

  it("publisher references Organization @id", () => {
    const json = buildArticleJsonLd(BASE_SETTINGS, { title: "T", description: "D", url });
    const parsed = JSON.parse(json) as Record<string, unknown>;
    const publisher = parsed.publisher as Record<string, unknown>;
    expect(String(publisher?.["@id"])).toMatch(/\/#organization$/);
  });

  it("includes datePublished and dateModified when provided", () => {
    const pub = new Date("2026-01-01");
    const mod = new Date("2026-06-01");
    const json = buildArticleJsonLd(BASE_SETTINGS, {
      title: "T",
      description: "D",
      url,
      publishedAt: pub,
      updatedAt: mod,
    });
    const parsed = JSON.parse(json) as Record<string, unknown>;
    expect(parsed.datePublished).toBe(pub.toISOString());
    expect(parsed.dateModified).toBe(mod.toISOString());
  });

  it("does not include AggregateRating", () => {
    const json = buildArticleJsonLd(BASE_SETTINGS, { title: "T", description: "D", url });
    expect(json).not.toContain("AggregateRating");
  });
});

describe("SITEMAP_STATIC_PATHS", () => {
  it("does not include noindex utility pages", () => {
    expect(SITEMAP_STATIC_PATHS).not.toContain("/search");
    expect(SITEMAP_STATIC_PATHS).not.toContain("/privacy/request");
  });

  it("includes core public pages", () => {
    for (const path of ["/destinations", "/regions", "/plans", "/about", "/blog"]) {
      expect(SITEMAP_STATIC_PATHS).toContain(path);
    }
    // homepage is stored as empty string
    expect(SITEMAP_STATIC_PATHS).toContain("");
  });
});

describe("detectDuplicatePlans", () => {
  it("returns empty array for empty input", () => {
    expect(detectDuplicatePlans([])).toEqual([]);
  });

  it("detects identical data/validity plans with similar names (Jaccard >= 0.6)", () => {
    // "Japan 3GB 30Days FUP1Mbps" vs "Japan 3GB 30Days FUP512Kbps"
    // shared: japan, 3gb, 30days (3), union: 5 -> Jaccard = 0.6
    const plans = [
      {
        id: "1",
        slug: "japan-3gb-30d-a",
        name: "Japan 3GB 30Days FUP1Mbps",
        dataMb: 3072,
        validityDays: 30,
        priceMinor: 1500,
        coverageSummary: "Japan",
        destinationName: "Japan",
        destinationSlug: "japan",
      },
      {
        id: "2",
        slug: "japan-3gb-30d-b",
        name: "Japan 3GB 30Days FUP512Kbps",
        dataMb: 3072,
        validityDays: 30,
        priceMinor: 1500,
        coverageSummary: "Japan",
        destinationName: "Japan",
        destinationSlug: "japan",
      },
    ];
    const groups = detectDuplicatePlans(plans);
    expect(groups.length).toBe(1);
    expect(groups[0]!.plans.length).toBe(2);
  });

  it("does not flag plans with different data as duplicates", () => {
    const plans = [
      {
        id: "1",
        slug: "japan-3gb",
        name: "Japan 3GB 30Days",
        dataMb: 3072,
        validityDays: 30,
        priceMinor: 1500,
        coverageSummary: "Japan",
        destinationName: "Japan",
        destinationSlug: "japan",
      },
      {
        id: "2",
        slug: "japan-5gb",
        name: "Japan 5GB 30Days",
        dataMb: 5120,
        validityDays: 30,
        priceMinor: 2000,
        coverageSummary: "Japan",
        destinationName: "Japan",
        destinationSlug: "japan",
      },
    ];
    expect(detectDuplicatePlans(plans).length).toBe(0);
  });

  it("does not flag plans with very different names (Jaccard < 0.6)", () => {
    // "Japan Plan" vs "Tokyo Data Package Ultra Premium" -> low overlap
    const plans = [
      {
        id: "1",
        slug: "a",
        name: "Japan Plan",
        dataMb: 3072,
        validityDays: 30,
        priceMinor: 1500,
        coverageSummary: "Japan",
        destinationName: "Japan",
        destinationSlug: "japan",
      },
      {
        id: "2",
        slug: "b",
        name: "Tokyo Data Package Ultra Premium",
        dataMb: 3072,
        validityDays: 30,
        priceMinor: 1600,
        coverageSummary: "Japan",
        destinationName: "Japan",
        destinationSlug: "japan",
      },
    ];
    expect(detectDuplicatePlans(plans).length).toBe(0);
  });
});
