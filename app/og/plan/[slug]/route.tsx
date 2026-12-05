import { ImageResponse } from "next/og";
import { getDb } from "@/lib/db/client";
import { getPlanBySlug } from "@/lib/catalog";
import { formatData, formatMoney } from "@/lib/money";

/**
 * 1200×630 PNG for Open Graph / Merchant listings and Product structured data.
 * Fixes Google Merchant "Missing field: image" on plan pages.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const db = await getDb();
  const plan = await getPlanBySlug(db, slug);
  if (!plan || plan.status !== "published") return new Response("Not found", { status: 404 });

  const title = `${plan.destinationName} eSIM`;
  const subtitle = `${formatData(plan.dataMb)} · ${plan.validityDays} days`;
  const price = `from ${formatMoney(plan.priceMinor, plan.currency)}`;
  const coverage = plan.coverageSummary ? plan.coverageSummary.slice(0, 60) : plan.destinationName;

  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          background: "#0d1424",
          position: "relative",
        }}
      >
        {/* gradient accent */}
        <div
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            width: 480,
            height: 630,
            background: "radial-gradient(ellipse at top right, rgba(90,207,112,0.18) 0%, transparent 70%)",
            display: "flex",
          }}
        />
        {/* content */}
        <div
          style={{
            position: "absolute",
            left: 0,
            bottom: 0,
            width: 1200,
            display: "flex",
            flexDirection: "column",
            padding: "56px 72px",
            color: "#ffffff",
          }}
        >
          <div style={{ display: "flex", fontSize: 24, color: "#5acf70", letterSpacing: 2, marginBottom: 20 }}>
            {"ESIMPROVE · eSIM"}
          </div>
          <div style={{ display: "flex", fontSize: 80, fontWeight: 700, lineHeight: 1.05, marginBottom: 20 }}>
            {title}
          </div>
          <div style={{ display: "flex", fontSize: 44, color: "#b4c0d4", marginBottom: 16 }}>
            {subtitle}
          </div>
          <div style={{ display: "flex", flexDirection: "row", gap: 48, alignItems: "center" }}>
            <div style={{ display: "flex", fontSize: 38, color: "#5acf70", fontWeight: 600 }}>
              {price}
            </div>
            <div style={{ display: "flex", fontSize: 26, color: "#6b7c9e" }}>
              {coverage}
            </div>
          </div>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" },
    },
  );
}
