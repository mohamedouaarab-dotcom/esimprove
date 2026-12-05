/**
 * Route 404 tests (Priority 1.1–1.2).
 *
 * Two levels:
 * 1. Static: each dynamic route file imports notFound() and calls it on a
 *    missing-entity check (guards against accidental removal).
 * 2. Integration: the lookup functions that gate each route return null for
 *    an unknown slug, confirming the notFound() call path is reachable.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { DatabaseHandle } from "@/lib/db/client";
import { getDestinationBySlug, getPlanBySlug, getRegionBySlug } from "@/lib/catalog";
import { getGuide } from "@/lib/guides";
import { getPublishedArticleBySlug } from "@/lib/blog";
import { makeTestDb } from "./helpers/db";

// ---------------------------------------------------------------------------
// 1. Static: every dynamic route must import and call notFound()
// ---------------------------------------------------------------------------

const DYNAMIC_ROUTES = [
  "app/destinations/[slug]/page.tsx",
  "app/plans/[slug]/page.tsx",
  "app/regions/[slug]/page.tsx",
  "app/blog/[slug]/page.tsx",
  "app/guides/[slug]/page.tsx",
];

describe("dynamic route 404 guard (static check)", () => {
  for (const route of DYNAMIC_ROUTES) {
    it(`${route} imports and calls notFound()`, () => {
      const src = readFileSync(join(process.cwd(), route), "utf-8");
      expect(src).toContain(`from "next/navigation"`);
      expect(src).toContain("notFound()");
    });

    it(`${route} calls notFound() in generateMetadata`, () => {
      const src = readFileSync(join(process.cwd(), route), "utf-8");
      // generateMetadata section must contain at least one notFound() call
      const metaSection = src.slice(0, src.indexOf("export default async function"));
      expect(metaSection).toContain("notFound()");
    });
  }
});

// ---------------------------------------------------------------------------
// 2. Integration: lookup functions return null for unknown slugs
// ---------------------------------------------------------------------------

describe("route lookup functions return null for missing slugs", () => {
  let handle: DatabaseHandle;

  beforeAll(async () => {
    handle = await makeTestDb();
  });

  afterAll(async () => {
    await handle.close();
  });

  it("getDestinationBySlug returns null for unknown slug", async () => {
    expect(await getDestinationBySlug(handle.db, "this-slug-does-not-exist-xyzzy")).toBeNull();
  });

  it("getDestinationBySlug returns a row for a known demo slug", async () => {
    expect(await getDestinationBySlug(handle.db, "japan")).not.toBeNull();
  });

  it("getPlanBySlug returns null for unknown slug", async () => {
    expect(await getPlanBySlug(handle.db, "this-plan-does-not-exist-xyzzy")).toBeNull();
  });

  it("getRegionBySlug returns null for unknown slug", async () => {
    expect(await getRegionBySlug(handle.db, "this-region-does-not-exist-xyzzy")).toBeNull();
  });

  it("getRegionBySlug returns a row for a known demo slug", async () => {
    expect(await getRegionBySlug(handle.db, "europe")).not.toBeNull();
  });

  it("getGuide returns undefined for unknown slug", () => {
    expect(getGuide("this-guide-does-not-exist-xyzzy")).toBeUndefined();
  });

  it("getGuide returns a guide for a known slug", () => {
    expect(getGuide("before-you-travel")).toBeDefined();
  });

  it("getPublishedArticleBySlug returns null for unknown slug", async () => {
    expect(
      await getPublishedArticleBySlug(handle.db, "this-article-does-not-exist-xyzzy"),
    ).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// 3. Sitemap: getCatalogSyncTimestamp returns null when no syncs recorded
// ---------------------------------------------------------------------------

describe("getCatalogSyncTimestamp", () => {
  let handle: DatabaseHandle;

  beforeAll(async () => {
    handle = await makeTestDb();
  });

  afterAll(async () => {
    await handle.close();
  });

  it("returns null when supplierConnections table has no rows", async () => {
    // The demo DB has no supplier connections, so it returns null.
    const { getCatalogSyncTimestamp } = await import("@/lib/catalog");
    const result = await getCatalogSyncTimestamp(handle.db);
    // null means "no genuine sync recorded" — callers must not substitute a fake date.
    expect(result).toBeNull();
  });
});
