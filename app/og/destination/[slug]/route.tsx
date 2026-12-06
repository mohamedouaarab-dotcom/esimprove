import { ImageResponse } from "next/og";
import { getDb } from "@/lib/db/client";
import { getDestinationBySlug, getPlansForDestination } from "@/lib/catalog";
import { destinationFacts } from "@/lib/destination-facts";
import { formatData, formatMoney } from "@/lib/money";

/** 1200×630 PNG social card for /destinations/[slug]: country and from-price. */
export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const db = await getDb();
  const row = await getDestinationBySlug(db, slug);
  if (!row) return new Response("Not found", { status: 404 });
  const facts = destinationFacts(await getPlansForDestination(db, row.destination.id));

  const title = `${row.destination.name} eSIM`;
  const price = facts ? `from ${formatMoney(facts.fromPriceMinor, facts.currency)}` : "Travel data plans";
  const subtitle = facts
    ? `${facts.planCount} plans · ${formatData(facts.minDataMb)}–${formatData(facts.maxDataMb)} · ${facts.minValidityDays}–${facts.maxValidityDays} days`
    : "Instant QR delivery · No roaming fees";

  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", background: "#0d1424", position: "relative" }}>
        <div
          style={{
            position: "absolute",
            top: 0,
            right: 0,
            width: 520,
            height: 630,
            display: "flex",
            background: "radial-gradient(ellipse at top right, rgba(90,207,112,0.2) 0%, transparent 70%)",
          }}
        />
        <div
          style={{
            position: "absolute",
            left: 0,
            bottom: 0,
            width: 1200,
            display: "flex",
            flexDirection: "column",
            padding: "64px 80px",
            color: "#ffffff",
          }}
        >
          <div style={{ display: "flex", fontSize: 26, color: "#5acf70", letterSpacing: 2, marginBottom: 20 }}>
            {"ESIMPROVE · TRAVEL eSIM"}
          </div>
          <div style={{ display: "flex", fontSize: 92, fontWeight: 700, lineHeight: 1.05, marginBottom: 24 }}>{title}</div>
          <div style={{ display: "flex", fontSize: 56, color: "#5acf70", fontWeight: 700, marginBottom: 18 }}>{price}</div>
          <div style={{ display: "flex", fontSize: 32, color: "#b4c0d4" }}>{subtitle}</div>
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
