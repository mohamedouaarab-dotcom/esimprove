import Link from "next/link";
import { formatMoney } from "@/lib/money";
import type { DestinationSummary } from "@/lib/catalog";
import { ArrowRight } from "@/components/icons";
import { DestinationFlag } from "@/components/country-flag";
import { getI18n } from "@/lib/i18n/server";
import { localizedCountryName } from "@/lib/i18n/config";

export async function DestinationCard({ destination }: { destination: DestinationSummary }) {
  const { t, href, locale } = await getI18n();
  const countryName = localizedCountryName(destination.countryCode, locale, destination.name);
  const regionName = t(`region.${destination.regionSlug}`);
  return (
    <article className={`card destination-card accent-${destination.accent}`}>
      <Link href={href(`/destinations/${destination.slug}`)} className="destination-card-link">
        <div className="destination-art" aria-hidden="true">
          <span className="destination-card-flag">
            <DestinationFlag
              countryCode={destination.countryCode}
              name={countryName}
              coverage={destination.coverage}
              size="lg"
            />
          </span>
          <span className="destination-orbit" />
        </div>
        <div className="destination-card-body">
          <p className="eyebrow">{regionName}</p>
          <h3>{countryName}</h3>
          <p>
            {locale === "en"
              ? destination.summary
              : (destination.coverage?.length ?? 0) > 1
                ? t("catalog.bundleSummary", { count: destination.coverage?.length ?? 0 })
                : t("catalog.destinationSummary", { country: countryName })}
          </p>
          <div className="destination-card-footer">
            <span>{t("catalog.destinationPlanCount", { count: destination.planCount })}</span>
            {destination.fromPriceMinor !== null ? (
              <span dir="ltr">
                {t("catalog.fromPrice", {
                  price: formatMoney(destination.fromPriceMinor, "USD"),
                })}
              </span>
            ) : null}
            <ArrowRight className="inline-icon" />
          </div>
        </div>
      </Link>
    </article>
  );
}
