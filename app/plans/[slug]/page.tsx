import type { Metadata } from "next";
import Link from "next/link";
import { DestinationFlag } from "@/components/country-flag";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { getDb } from "@/lib/db/client";
import { getPlanBySlug, getPlansForDestination } from "@/lib/catalog";
import { checkFulfillmentReadiness } from "@/lib/fulfillment-readiness";
import { addToCartAction } from "@/app/actions/cart";
import { formatData, formatMoney, isUnlimitedData } from "@/lib/money";
import { siteUrl } from "@/lib/config";
import { EditorialGuideCard } from "@/components/blog/editorial-guide-card";
import { editorialForDestination, editorialForRegion } from "@/lib/editorial";
import { absoluteLocalizedUrl, localizedCountryName } from "@/lib/i18n/config";
import { localizedMetadata } from "@/lib/i18n/metadata";
import { getI18n } from "@/lib/i18n/server";
import {
  demoPlan,
  demoProductEnabled,
  isDemoProductSlug,
} from "@/lib/demo-plan";
import {
  AlertIcon,
  ArrowRight,
  CartIcon,
  CheckIcon,
  ClockIcon,
  GlobeIcon,
  QrIcon,
  ShieldIcon,
  SignalIcon,
} from "@/components/icons";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { t } = await getI18n();
  if (demoProductEnabled() && isDemoProductSlug(slug)) {
    return localizedMetadata({
      path: `/plans/${demoPlan.slug}`,
      title: t("demo.metaTitle"),
      description: t("demo.metaDescription"),
      robots: { index: false, follow: false },
    });
  }
  const db = await getDb();
  const plan = await getPlanBySlug(db, slug);
  if (!plan || plan.status !== "published") notFound();
  const ogImageUrl = `${siteUrl}/og/plan/${plan.slug}`;
  return localizedMetadata({
    path: `/plans/${plan.slug}`,
    // Supplier plan names already start with the country ("Spain 3GB 30Days").
    title: plan.name.toLowerCase().startsWith(plan.destinationName.toLowerCase())
      ? t("plan.seoTitle", { plan: plan.name, price: formatMoney(plan.priceMinor, plan.currency) })
      : t("catalog.planMetaTitle", { country: plan.destinationName, plan: plan.name }),
    description: t("plan.metaDescription", {
      country: plan.destinationName,
      data: formatData(plan.dataMb, t("common.unlimited")),
      days: plan.validityDays,
      price: formatMoney(plan.priceMinor, plan.currency),
      networks: plan.networkSummary || "—",
    }),
    // Plan pages are kept out of Google's index to protect crawl budget for
    // the 245 destination pages that actually rank. They stay follow:true so
    // link equity from destination pages flows through.
    robots: { index: false, follow: true },
    openGraph: {
      images: [
        {
          url: ogImageUrl,
          width: 1200,
          height: 630,
          alt: `${plan.destinationName} eSIM plan`,
        },
      ],
    },
  });
}

export default async function PlanPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const { t, href, locale } = await getI18n();
  const demo = demoProductEnabled() && isDemoProductSlug(slug);
  const plan = demo ? demoPlan : await getPlanBySlug(await getDb(), slug);
  if (!plan || plan.status !== "published") notFound();
  const countryName = localizedCountryName(plan.countryCode, locale, plan.destinationName);
  const dataLabel = isUnlimitedData(plan.dataMb) ? t("common.unlimited") : formatData(plan.dataMb);
  const planRegionName = t(`region.${plan.regionSlug}`);
  const nonce = demo ? undefined : ((await headers()).get("x-nonce") ?? undefined);
  const related = demo
    ? []
    : (await getPlansForDestination(await getDb(), plan.destinationId)).filter(
        (item) => item.id !== plan.id,
      );
  const knownFeatureKeys: Record<string, string> = {
    "Data-only plan": t("catalog.featureDataOnly"),
    "QR or manual activation": t("catalog.featureQr"),
    "Install before travel": t("catalog.featureInstall"),
  };
  const features = demo
    ? [t("demo.featureLocal"), t("demo.featureNoSupplier"), t("demo.featureNoPayment")]
    : [...plan.features.map((f) => knownFeatureKeys[f] ?? f), t("catalog.installIncluded")];

  const breadcrumbJsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: t("nav.plans"),
        item: absoluteLocalizedUrl("/plans", locale, siteUrl),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: plan.destinationName,
        item: absoluteLocalizedUrl(`/destinations/${plan.destinationSlug}`, locale, siteUrl),
      },
      {
        "@type": "ListItem",
        position: 3,
        name: plan.name,
        item: absoluteLocalizedUrl(`/plans/${plan.slug}`, locale, siteUrl),
      },
    ],
  };

  // Plan FAQs built from verifiable plan data only — no fabricated claims.
  const planFaqs: Array<{ question: string; answer: string }> = [];
  if (!demo) {
    // Data FAQ
    const unlimitedFeature = plan.features.find((f) => f.startsWith("Unlimited data"));
    const unlimitedDailyFeature = plan.features.find((f) => f.startsWith("Unlimited daily"));
    const dailyFupFeature = plan.features.find((f) => f.includes("per day, then reduced speed"));
    const dailyPauseFeature = plan.features.find((f) => f.includes("per day, then service pauses"));
    const speedFeature = plan.features.find((f) => f.startsWith("Network:"));
    let dataAnswer: string;
    if (unlimitedFeature) {
      dataAnswer =
        "This plan provides unlimited data, subject to fair-use terms. Speed limits may apply — check the plan name for details.";
    } else if (unlimitedDailyFeature) {
      dataAnswer = "This plan provides unlimited daily data.";
    } else if (dailyFupFeature) {
      dataAnswer = `This plan provides ${formatData(plan.dataMb)} per day. After reaching the daily limit, data continues at a reduced speed.`;
    } else if (dailyPauseFeature) {
      dataAnswer = `This plan provides ${formatData(plan.dataMb)} per day. After the daily limit is reached, data pauses until midnight.`;
    } else {
      dataAnswer = `This plan includes ${formatData(plan.dataMb)} of data.`;
    }
    if (speedFeature) dataAnswer += ` ${speedFeature.replace("Network:", "Network speed:").trim()}.`;
    planFaqs.push({ question: t("plan.faqDataQ"), answer: dataAnswer });

    // Validity FAQ
    const activationStartFeature = plan.features.find((f) => f.startsWith("Validity starts"));
    const activationWindowFeature = plan.features.find((f) => f.startsWith("Activate within"));
    let validityAnswer = `This plan is valid for ${plan.validityDays} days`;
    if (activationStartFeature) validityAnswer += `. ${activationStartFeature}.`;
    else validityAnswer += ".";
    if (activationWindowFeature) validityAnswer += ` ${activationWindowFeature}.`;
    planFaqs.push({ question: t("plan.faqValidityQ"), answer: validityAnswer });

    // Coverage FAQ
    if (plan.coverageSummary) {
      planFaqs.push({
        question: t("plan.faqCoverageQ"),
        answer: `This plan covers ${plan.coverageSummary}. Coverage depends on the local network operators available in that area.`,
      });
    }

    // Activation FAQ
    planFaqs.push({ question: t("plan.faqActivationQ"), answer: t("plan.faqActivationA") });
  }

  // Offer availability mirrors checkout: "InStock" only when the supplier can
  // fulfil the order right now (live ordering on and enough supplier balance).
  const purchasable = demo
    ? false
    : (
        await checkFulfillmentReadiness(await getDb(), [
          { supplierKey: plan.supplierKey, unitCostMinor: plan.costMinor, quantity: 1 },
        ])
      ).ok;
  // Pass readers (and link equity) from the plan to its in-depth travel guide.
  const guide = editorialForDestination(plan.destinationSlug) ?? editorialForRegion(plan.regionSlug);
  const planUrl = absoluteLocalizedUrl(`/plans/${plan.slug}`, locale, siteUrl);
  const ogImageUrl = `${siteUrl}/og/plan/${plan.slug}`;
  const productJsonLd = {
    "@context": "https://schema.org",
    "@type": "Product",
    "@id": `${planUrl}#product`,
    name: `${plan.destinationName} eSIM — ${formatData(plan.dataMb)}, ${plan.validityDays} days`,
    image: ogImageUrl,
    description: t("plan.metaDescription", {
      country: plan.destinationName,
      data: formatData(plan.dataMb),
      days: plan.validityDays,
      price: formatMoney(plan.priceMinor, plan.currency),
      networks: plan.networkSummary || "—",
    }),
    sku: plan.slug,
    category: "Prepaid travel eSIM data plan",
    brand: { "@type": "Brand", name: "ESIMPROVE" },
    url: planUrl,
    additionalProperty: [
      { "@type": "PropertyValue", name: "Data allowance", value: formatData(plan.dataMb) },
      { "@type": "PropertyValue", name: "Validity", value: `${plan.validityDays} days` },
      { "@type": "PropertyValue", name: "Coverage", value: plan.coverageSummary },
      ...(plan.networkSummary ? [{ "@type": "PropertyValue", name: "Networks", value: plan.networkSummary }] : []),
    ],
    offers: {
      "@type": "Offer",
      url: planUrl,
      price: (plan.priceMinor / 100).toFixed(2),
      priceCurrency: plan.currency,
      availability: purchasable ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      seller: { "@type": "Organization", name: "ESIMPROVE", url: siteUrl },
    },
  };

  const faqJsonLd =
    planFaqs.length > 0
      ? {
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: planFaqs.map(({ question, answer }) => ({
            "@type": "Question",
            name: question,
            acceptedAnswer: { "@type": "Answer", text: answer },
          })),
        }
      : null;

  return (
    <>
      {!demo ? (
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: JSON.stringify(breadcrumbJsonLd) }}
        />
      ) : null}
      {!demo ? (
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: JSON.stringify(productJsonLd) }}
        />
      ) : null}
      {faqJsonLd ? (
        <script
          type="application/ld+json"
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
        />
      ) : null}
      <nav aria-label="Breadcrumb">
        <ol className="breadcrumbs">
          <li>
            <Link href={href("/plans")}>{t("nav.plans")}</Link>
          </li>
          <li>
            <Link
              href={href(
                demo
                  ? `/plans?region=${plan.regionSlug}`
                  : `/destinations/${plan.destinationSlug}`,
              )}
            >
              {countryName}
            </Link>
          </li>
          <li aria-current="page">
            {demo ? plan.name : `${dataLabel} · ${plan.validityDays} ${t("common.days")}`}
          </li>
        </ol>
      </nav>

      <div className="split">
        <div className="stack">
          <section className={`card plan-detail accent-${plan.accent}`}>
            {demo ? (
              <p>
                <span className="badge badge-demo">{t("demo.badge")}</span>
              </p>
            ) : null}
            <p className="eyebrow plan-card-place">
              <DestinationFlag countryCode={plan.countryCode} name={countryName} coverage={plan.coverage} />
              <span>
                {countryName} · {planRegionName}
              </span>
            </p>
            <div className="plan-detail-head">
              <div>
                <h1>
                  {demo ? plan.name : `${dataLabel} · ${plan.validityDays} ${t("common.days")}`}
                </h1>
                <p className="lead">
                  {demo ? t("demo.shortDescription") : t("catalog.planDescription", { country: countryName })}
                </p>
              </div>
            </div>
            <div className="plan-detail-stats">
              <div>
                <strong dir="ltr">{formatData(plan.dataMb, t("common.unlimited"))}</strong>
                <span>{t("catalog.data")}</span>
              </div>
              <div>
                <strong dir="ltr">
                  {plan.validityDays} {t("common.days")}
                </strong>
                <span>{t("catalog.validity")}</span>
              </div>
              <div>
                <strong>{demo ? t("demo.coverageValue") : plan.coverageSummary}</strong>
                <span>{t("catalog.coverageLabel")}</span>
              </div>
            </div>
            {demo ? (
              <div className="callout callout-warning">
                <AlertIcon className="inline-icon" />
                <p>{t("demo.detailDescription")}</p>
              </div>
            ) : (
              <div className="callout">
                <ShieldIcon className="inline-icon" />
                <p>{t("catalog.coverageNote")}</p>
              </div>
            )}
          </section>

          <section className="card form" aria-labelledby="plan-included">
            <h2 id="plan-included">{t("catalog.includesTitle")}</h2>
            <ul className="check-list">
              {features.map((feature) => (
                <li key={feature}>
                  <CheckIcon className="inline-icon" /> {feature}
                </li>
              ))}
            </ul>
          </section>

          <section className="card form" aria-labelledby="plan-before">
            <h2 id="plan-before">{t("catalog.beforeInstall")}</h2>
            <div className="grid grid-2">
              <div className="stack-sm">
                <h3>
                  <SignalIcon className="inline-icon" /> {t("catalog.checkDevice")}
                </h3>
                <p className="muted small">{t("catalog.checkDeviceBody")}</p>
                <Link
                  className="button button-ghost button-small"
                  href={href("/compatibility")}
                >
                  {t("catalog.checkCompatibility")} <ArrowRight className="inline-icon" />
                </Link>
              </div>
              <div className="stack-sm">
                <h3>
                  <QrIcon className="inline-icon" /> {t("catalog.readGuide")}
                </h3>
                <p className="muted small">{t("catalog.readGuideBody")}</p>
                <Link className="button button-ghost button-small" href={href("/guides")}>
                  {t("catalog.openGuides")} <ArrowRight className="inline-icon" />
                </Link>
              </div>
            </div>
            {guide ? (
              <EditorialGuideCard
                article={guide}
                href={href}
                eyebrow={t("blog.guideEyebrow")}
                linkLabel={t("blog.readGuide")}
              />
            ) : null}
          </section>

          {planFaqs.length > 0 ? (
            <section className="card form" aria-labelledby="plan-faqs">
              <h2 id="plan-faqs">{t("plan.faqTitle")}</h2>
              <dl className="faq-list">
                {planFaqs.map(({ question, answer }) => (
                  <div key={question}>
                    <dt className="faq-question">{question}</dt>
                    <dd className="faq-answer muted small">{answer}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ) : null}
        </div>

        <aside className="checkout-sidebar" aria-label={t("catalog.purchasePlan")}>
          <section className="card summary-card">
            {demo ? (
              <p>
                <span className="badge badge-demo">{t("demo.badge")}</span>
              </p>
            ) : null}
            <div className="price-block" style={{ marginTop: "0.7rem" }}>
              <span className="price" dir="ltr">
                {formatMoney(plan.priceMinor, plan.currency)}
              </span>
            </div>
            <div className="summary-row">
              <span>{t("catalog.data")}</span>
              <span dir="ltr">{formatData(plan.dataMb, t("common.unlimited"))}</span>
            </div>
            <div className="summary-row">
              <span>{t("catalog.validity")}</span>
              <span dir="ltr">
                {plan.validityDays} {t("common.days")}
              </span>
            </div>
            <div className="summary-row">
              <span>{t("catalog.activation")}</span>
              <span>
                {demo ? t("demo.activationValue") : t("catalog.activationValue")}
              </span>
            </div>
            <div className="summary-row">
              <span>{t("catalog.payment")}</span>
              <span>{demo ? t("demo.paymentValue") : t("catalog.paymentValue")}</span>
            </div>
            <div className="summary-total">
              <span>{t("common.total")}</span>
              <span dir="ltr">{formatMoney(plan.priceMinor, plan.currency)}</span>
            </div>
            {demo ? (
              <div className="stack-sm" style={{ marginTop: "1rem" }}>
                <Link className="button button-wide" href={href("/checkout?demo=1")}>
                  <ArrowRight className="inline-icon" /> {t("demo.previewCheckout")}
                </Link>
                <p className="form-note">{t("demo.previewExplain")}</p>
              </div>
            ) : (
              <div className="stack-sm" style={{ marginTop: "1rem" }}>
                <form action={addToCartAction} data-analytics-cart-add>
                  <input type="hidden" name="planId" value={plan.id} />
                  <input type="hidden" name="quantity" value="1" />
                  <input type="hidden" name="checkout" value="1" />
                  <button className="button button-wide" type="submit">
                    <CartIcon className="inline-icon" /> {t("catalog.buyPlan")}
                  </button>
                </form>
                <form action={addToCartAction} data-analytics-cart-add>
                  <input type="hidden" name="planId" value={plan.id} />
                  <input type="hidden" name="quantity" value="1" />
                  <button className="button button-secondary button-wide" type="submit">
                    {t("catalog.addToCart")}
                  </button>
                </form>
              </div>
            )}
            <p className="form-note">
              <ClockIcon className="inline-icon" />{" "}
              {demo ? t("demo.priceNote") : t("catalog.chargeNote")}
            </p>
          </section>
          <section className="card summary-card">
            <h2>
              <GlobeIcon className="inline-icon" /> {t("catalog.needDestination")}
            </h2>
            <p className="muted small">{t("catalog.needDestinationBody")}</p>
            <Link className="button button-ghost button-small" href={href("/plans")}>
              {t("catalog.allPlans")} <ArrowRight className="inline-icon" />
            </Link>
          </section>
        </aside>
      </div>

      {related.length > 0 ? (
        <section className="section" aria-labelledby="related-plans">
          <div className="section-heading">
            <div>
              <p className="eyebrow">{t("catalog.sameDestination")}</p>
              <h2 id="related-plans">{t("catalog.compareOther")}</h2>
            </div>
          </div>
          <div className="grid grid-3">
            {related.map((item) => (
              <article key={item.id} className={`card plan-card accent-${item.accent}`}>
                <div className="plan-card-top">
                  <div>
                    <p className="eyebrow">{item.name}</p>
                    <h3>
                      <Link href={href(`/plans/${item.slug}`)}>
                        {t("catalog.planDays", {
                          data: formatData(item.dataMb, t("common.unlimited")),
                          count: item.validityDays,
                        })}
                      </Link>
                    </h3>
                  </div>
                </div>
                <div className="plan-card-bottom">
                  <span className="price" dir="ltr">
                    {formatMoney(item.priceMinor, item.currency)}
                  </span>
                  <Link className="button button-ghost button-small" href={href(`/plans/${item.slug}`)}>
                    {t("common.details")}
                  </Link>
                </div>
              </article>
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
