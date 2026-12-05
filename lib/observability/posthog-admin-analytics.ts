/**
 * Server-only, aggregate-only PostHog reports for the admin analytics page.
 *
 * Every query in this module returns counts or public page/source labels. It
 * never reads person properties, distinct ids, emails, IPs or raw event rows.
 * PostHog data is consent-gated, so the dashboard labels it separately from
 * database-verified revenue and orders.
 */

import type { EnvLike } from "./env";
import { runPostHogQuery, type PostHogQueryFailureReason } from "./posthog-query";

export type PostHogRangeKey = "24h" | "7d" | "30d" | "90d";

export interface PostHogRange {
  key: PostHogRangeKey;
  label: string;
  from: Date;
  to: Date;
  days: number;
  hours: number;
  bucket: "hour" | "day";
}

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

export function resolvePostHogRange(input?: string, now: Date = new Date()): PostHogRange {
  const key: PostHogRangeKey =
    input === "24h" || input === "30d" || input === "90d" ? input : "7d";
  const days = key === "24h" ? 1 : Number(key.slice(0, -1));
  const today = startOfUtcDay(now);
  const from =
    key === "24h"
      ? new Date(now.getTime() - 24 * 3_600_000)
      : new Date(today.getTime() - (days - 1) * 86_400_000);

  return {
    key,
    label:
      key === "24h"
        ? "Last 24 hours"
        : key === "30d"
          ? "Last 30 days"
          : key === "90d"
            ? "Last 90 days"
            : "Last 7 days",
    from,
    to: now,
    days,
    hours: key === "24h" ? 24 : days * 24,
    bucket: key === "24h" ? "hour" : "day",
  };
}

/** HogQL window predicate. All values are derived from the validated range. */
function windowSql(range: PostHogRange): string {
  if (range.key === "24h") return "timestamp >= now() - INTERVAL 24 HOUR";
  return `timestamp >= toStartOfDay(now() - INTERVAL ${range.days - 1} DAY)`;
}

function bucketSql(range: PostHogRange): string {
  return range.bucket === "hour" ? "toString(toStartOfHour(timestamp))" : "toString(toDate(timestamp))";
}

function normalizeBucket(value: string, bucket: PostHogRange["bucket"]): string {
  if (bucket === "hour") {
    const normalized = value.replace(" ", "T");
    return `${normalized.slice(0, 13)}:00:00Z`;
  }
  return value.slice(0, 10);
}

function buildBuckets(range: PostHogRange): string[] {
  const buckets: string[] = [];
  if (range.bucket === "hour") {
    const end = new Date(Math.floor(range.to.getTime() / 3_600_000) * 3_600_000);
    for (let i = 23; i >= 0; i -= 1) {
      buckets.push(
        `${new Date(end.getTime() - i * 3_600_000).toISOString().slice(0, 13)}:00:00Z`,
      );
    }
    return buckets;
  }

  const start = new Date(
    Date.UTC(
      range.to.getUTCFullYear(),
      range.to.getUTCMonth(),
      range.to.getUTCDate() - (range.days - 1),
    ),
  );
  for (let i = 0; i < range.days; i += 1) {
    buckets.push(new Date(start.getTime() + i * 86_400_000).toISOString().slice(0, 10));
  }
  return buckets;
}

function num(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function text(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  return String(value);
}

/** Turns a public path into a short, human-readable label. */
export function humanizePostHogPath(path: string): string {
  const clean = path.split(/[?#]/)[0] ?? "";
  const withoutLocale = clean.replace(/^\/[a-z]{2}(?=\/)/, "");
  const segments = withoutLocale.split("/").filter(Boolean);
  const last = segments.length > 0 ? segments[segments.length - 1] : "";
  if (!last) return "Home";
  return last.replace(/[-_]+/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

export interface PostHogBreakdownRow {
  label: string;
  visitors: number;
  pageViews: number;
  percentage: number;
}

export interface PostHogTrendPoint {
  bucket: string;
  visitors: number;
  pageViews: number;
}

export interface PostHogCommerceMetrics {
  addToCart: { events: number; visitors: number };
  checkoutStarted: { events: number; visitors: number };
  paymentSuccessful: { events: number; visitors: number };
  paymentFailed: { events: number; visitors: number };
}

export interface PostHogFunnelStage {
  key: string;
  label: string;
  visitors: number;
  fromPrevious: number | null;
  fromFirst: number | null;
}

export interface PostHogAnalytics {
  range: PostHogRange;
  overview: { visitors: number; pageViews: number; events: number };
  trend: PostHogTrendPoint[];
  countries: PostHogBreakdownRow[];
  sources: PostHogBreakdownRow[];
  pages: PostHogBreakdownRow[];
  destinations: PostHogBreakdownRow[];
  plans: PostHogBreakdownRow[];
  commerce: PostHogCommerceMetrics;
  funnel: PostHogFunnelStage[];
}

export type PostHogAnalyticsResult =
  | { ok: true; data: PostHogAnalytics }
  | { ok: false; reason: PostHogQueryFailureReason; status?: number };

export interface PostHogAnalyticsOptions {
  env?: EnvLike;
  fetchImpl?: typeof fetch;
  now?: Date;
  timeoutMs?: number;
}

const FUNNEL_DEFINITION = [
  { key: "$pageview", label: "Visited a page" },
  { key: "destination_viewed", label: "Viewed a destination" },
  { key: "plan_viewed", label: "Viewed a plan" },
  { key: "cart_item_added", label: "Added to cart" },
  { key: "checkout_started", label: "Started checkout" },
  { key: "payment_successful", label: "Payment successful" },
] as const;

function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 1000) / 10 : null;
}

function breakdownRows(
  rows: unknown[][],
  labelFor: (value: unknown) => string,
  totalVisitors: number,
): PostHogBreakdownRow[] {
  return rows
    .map((row) => {
      const visitors = num(row[1]);
      return {
        label: labelFor(row[0]),
        visitors,
        pageViews: num(row[2]),
        percentage: totalVisitors > 0 ? Math.round((visitors / totalVisitors) * 1000) / 10 : 0,
      };
    })
    .filter((row) => row.label.length > 0);
}

function commerceMetric(
  rows: unknown[][],
  event: string,
): { events: number; visitors: number } {
  const row = rows.find((entry) => text(entry[0]) === event);
  return { events: num(row?.[1]), visitors: num(row?.[2]) };
}

export async function getPostHogAnalytics(
  range: PostHogRange,
  options: PostHogAnalyticsOptions = {},
): Promise<PostHogAnalyticsResult> {
  const window = windowSql(range);
  const bucket = bucketSql(range);

  const queries = [
    {
      name: "esimprove admin: overview",
      query: `SELECT count(DISTINCT distinct_id) AS visitors,
                     countIf(event = '$pageview') AS pageviews,
                     count() AS events
              FROM events
              WHERE ${window}`,
    },
    {
      name: "esimprove admin: trend",
      query: `SELECT ${bucket} AS bucket,
                     count(DISTINCT distinct_id) AS visitors,
                     countIf(event = '$pageview') AS pageviews
              FROM events
              WHERE ${window}
              GROUP BY bucket
              ORDER BY bucket`,
    },
    {
      name: "esimprove admin: countries",
      query: `SELECT properties.$geoip_country_code AS country,
                     count(DISTINCT distinct_id) AS visitors,
                     countIf(event = '$pageview') AS pageviews
              FROM events
              WHERE ${window}
              GROUP BY country
              ORDER BY visitors DESC
              LIMIT 12`,
    },
    {
      name: "esimprove admin: sources",
      query: `SELECT properties.$referring_domain AS source,
                     count(DISTINCT distinct_id) AS visitors,
                     countIf(event = '$pageview') AS pageviews
              FROM events
              WHERE ${window} AND event = '$pageview'
              GROUP BY source
              ORDER BY visitors DESC
              LIMIT 12`,
    },
    {
      name: "esimprove admin: pages",
      query: `SELECT coalesce(properties.$pathname, properties.path, 'Unknown') AS path,
                     count(DISTINCT distinct_id) AS visitors,
                     count() AS views
              FROM events
              WHERE ${window} AND event = '$pageview'
              GROUP BY path
              ORDER BY views DESC
              LIMIT 12`,
    },
    {
      name: "esimprove admin: destinations",
      query: `SELECT coalesce(properties.path, properties.$pathname, 'Unknown') AS path,
                     count(DISTINCT distinct_id) AS visitors,
                     count() AS views
              FROM events
              WHERE ${window} AND event = 'destination_viewed'
              GROUP BY path
              ORDER BY views DESC
              LIMIT 12`,
    },
    {
      name: "esimprove admin: plans",
      query: `SELECT coalesce(properties.path, properties.$pathname, 'Unknown') AS path,
                     count(DISTINCT distinct_id) AS visitors,
                     count() AS views
              FROM events
              WHERE ${window} AND event = 'plan_viewed'
              GROUP BY path
              ORDER BY views DESC
              LIMIT 12`,
    },
    {
      name: "esimprove admin: commerce",
      query: `SELECT event, count() AS events, count(DISTINCT distinct_id) AS visitors
              FROM events
              WHERE ${window}
                AND event IN ('cart_item_added', 'checkout_started', 'payment_successful', 'payment_failed')
              GROUP BY event`,
    },
    {
      name: "esimprove admin: funnel",
      query: `SELECT event, count(DISTINCT distinct_id) AS visitors
              FROM events
              WHERE ${window}
                AND event IN ('$pageview', 'destination_viewed', 'plan_viewed', 'cart_item_added', 'checkout_started', 'payment_successful')
              GROUP BY event`,
    },
  ] as const;

  const results = await Promise.all(
    queries.map((entry) =>
      runPostHogQuery(entry.query, {
        env: options.env,
        fetchImpl: options.fetchImpl,
        timeoutMs: options.timeoutMs,
        name: entry.name,
      }),
    ),
  );

  const failed = results.find((result) => !result.ok);
  if (failed && !failed.ok) {
    return { ok: false, reason: failed.reason, status: failed.status };
  }

  const rows = results.map((result) => (result.ok ? result.rows : []));
  const [overviewRows, trendRows, countryRows, sourceRows, pageRows, destinationRows, planRows, commerceRows, funnelRows] =
    rows;

  const overviewRow = overviewRows?.[0] ?? [];
  const visitors = num(overviewRow[0]);
  const pageViews = num(overviewRow[1]);
  const events = num(overviewRow[2]);
  const trendMap = new Map(
    (trendRows ?? []).map((row) => [
      normalizeBucket(text(row[0]), range.bucket),
      { visitors: num(row[1]), pageViews: num(row[2]) },
    ]),
  );
  const trend = buildBuckets(range).map((entry) => ({
    bucket: entry,
    ...(trendMap.get(entry) ?? { visitors: 0, pageViews: 0 }),
  }));

  const funnelCounts = new Map((funnelRows ?? []).map((row) => [text(row[0]), num(row[1])]));
  const first = funnelCounts.get(FUNNEL_DEFINITION[0].key) ?? 0;
  const funnel = FUNNEL_DEFINITION.map((stage, index) => {
    const count = funnelCounts.get(stage.key) ?? 0;
    const previous = index === 0 ? null : (funnelCounts.get(FUNNEL_DEFINITION[index - 1].key) ?? 0);
    return {
      key: stage.key,
      label: stage.label,
      visitors: count,
      fromPrevious: previous === null ? null : percent(count, previous),
      fromFirst: index === 0 ? null : percent(count, first),
    };
  });

  return {
    ok: true,
    data: {
      range,
      overview: { visitors, pageViews, events },
      trend,
      countries: breakdownRows(countryRows ?? [], (value) => text(value) || "Unknown", visitors),
      sources: breakdownRows(sourceRows ?? [], (value) => text(value) || "Direct", visitors),
      pages: breakdownRows(pageRows ?? [], (value) => text(value) || "Unknown", visitors),
      destinations: breakdownRows(
        destinationRows ?? [],
        (value) => humanizePostHogPath(text(value) || "Unknown"),
        visitors,
      ),
      plans: breakdownRows(planRows ?? [], (value) => humanizePostHogPath(text(value) || "Unknown"), visitors),
      commerce: {
        addToCart: commerceMetric(commerceRows ?? [], "cart_item_added"),
        checkoutStarted: commerceMetric(commerceRows ?? [], "checkout_started"),
        paymentSuccessful: commerceMetric(commerceRows ?? [], "payment_successful"),
        paymentFailed: commerceMetric(commerceRows ?? [], "payment_failed"),
      },
      funnel,
    },
  };
}
