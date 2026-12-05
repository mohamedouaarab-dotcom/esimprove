import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { getDestinationsForRegion, getPlans, getRegionBySlug } from "@/lib/catalog";
import { DestinationCard } from "@/components/destination-card";
import { PlanCard } from "@/components/plan-card";
import { EditorialGuideCard } from "@/components/blog/editorial-guide-card";
import { editorialForRegion } from "@/lib/editorial";
import { getI18n } from "@/lib/i18n/server";
import { localizedMetadata } from "@/lib/i18n/metadata";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { t, locale } = await getI18n();
  const db = await getDb();
  const region = await getRegionBySlug(db, slug);
  if (!region) notFound();
  const regionName = t(`region.${region.slug}`);
  return localizedMetadata({
    path: `/regions/${region.slug}`,
    title: t("regions.metaRegionTitle", { region: regionName }),
    description:
      locale === "en"
        ? region.description || t("regions.metaRegionDescription", { region: regionName })
        : t("regions.metaRegionDescription", { region: regionName }),
  });
}

export default async function RegionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { t, href, locale } = await getI18n();
  const db = await getDb();
  const region = await getRegionBySlug(db, slug);
  if (!region) notFound();
  const regionName = t(`region.${region.slug}`);
  const regionDescription =
    locale === "en"
      ? region.description
      : t("regions.metaRegionDescription", { region: regionName });
  const guide = editorialForRegion(region.slug);
  const [destinations, plans] = await Promise.all([
    getDestinationsForRegion(db, region.slug),
    getPlans(db, { region: region.slug, limit: 12 }),
  ]);
  const totalPlanCount = destinations.reduce((sum, d) => sum + (d.planCount ?? 0), 0);

  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="breadcrumbs">
          <li>
            <Link href={href("/destinations")}>{t("regions.breadcrumbDestinations")}</Link>
          </li>
          <li aria-current="page">{regionName}</li>
        </ol>
      </nav>
      <div className="section-heading">
        <div>
          <p className="eyebrow">{t("regions.regionEyebrow")}</p>
          <h1>{t("regions.metaRegionTitle", { region: regionName })}</h1>
          <p className="lead">{regionDescription}</p>
          {guide ? (
            <EditorialGuideCard
              article={guide}
              href={href}
              eyebrow={t("blog.guideEyebrow")}
              linkLabel={t("blog.readGuide")}
            />
          ) : null}
          <div className="pill-row">
            <span className="badge badge-neutral">
              {t("home.explorer.destinationsCount", { count: destinations.length })}
            </span>
            <span className="badge badge-neutral">
              {totalPlanCount > plans.length
                ? t("regions.plansBadgeOf", { shown: plans.length, total: totalPlanCount })
                : t("catalog.plansBadge", { count: plans.length })}
            </span>
          </div>
        </div>
      </div>

      <section className="section" aria-labelledby="region-destinations">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{t("nav.countries")}</p>
            <h2 id="region-destinations">{t("regions.chooseCountry")}</h2>
          </div>
        </div>
        <div className="grid grid-4">
          {destinations.map((destination) => (
            <DestinationCard key={destination.id} destination={destination} />
          ))}
        </div>
      </section>

      <section className="section" aria-labelledby="region-plans">
        <div className="section-heading">
          <div>
            <p className="eyebrow">{t("regions.plansEyebrow")}</p>
            <h2 id="region-plans">{t("regions.plansAcross", { region: regionName })}</h2>
          </div>
          <Link className="button button-ghost" href={href(`/plans?region=${region.slug}`)}>
            {t("regions.seeAllPlans")}
          </Link>
        </div>
        <div className="grid grid-3">
          {plans.map((plan) => (
            <PlanCard key={plan.id} plan={plan} />
          ))}
        </div>
      </section>
    </>
  );
}
