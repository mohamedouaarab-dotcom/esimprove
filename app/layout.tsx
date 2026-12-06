import type { Metadata } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import { cache } from "react";
import "./globals.css";
import { SiteHeader } from "@/components/site-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteChrome } from "@/components/site-chrome";
import { I18nProvider } from "@/components/i18n-provider";
import {
  AnalyticsTracker,
  ConsentManager,
  Ga4Loader,
} from "@/components/analytics-tracker";
import { noIndex, siteName, siteUrl } from "@/lib/config";
import { getDb } from "@/lib/db/client";
import { defaultLegalSettings, loadLegalSettings, type LegalSettingsRow } from "@/lib/legal";
import {
  buildSiteJsonLd,
  loadSeoSettings,
  titleTemplateForNext,
  type SeoSettings,
} from "@/lib/seo";
import { getI18n } from "@/lib/i18n/server";
import {
  absoluteLocalizedUrl,
  localeDescriptors,
  localeOg,
  locales,
} from "@/lib/i18n/config";
import { DEFAULT_OG_IMAGE } from "@/lib/i18n/metadata";

// Every HTML response carries a per-request CSP nonce (proxy.ts → x-nonce) and
// the locale header, so pages cannot be statically rendered or ISR-cached.
export const dynamic = "force-dynamic";

const manrope = localFont({
  src: "./fonts/manrope-latin.woff2",
  weight: "400 800",
  style: "normal",
  display: "swap",
  variable: "--font-manrope",
  fallback: ["Segoe UI", "system-ui", "sans-serif"],
});



// Deduplicated per request: generateMetadata and the layout both need these.
const safeSettings = cache(async (): Promise<SeoSettings | null> => {
  try {
    const db = await getDb();
    return await loadSeoSettings(db);
  } catch {
    return null;
  }
});

const safeLegalSettings = cache(async (): Promise<LegalSettingsRow> => {
  try {
    const db = await getDb();
    return await loadLegalSettings(db);
  } catch {
    return defaultLegalSettings();
  }
});

export async function generateMetadata(): Promise<Metadata> {
  const [settings, i18n] = await Promise.all([safeSettings(), getI18n()]);
  const resolvedName = settings?.siteName || siteName;
  const title = settings?.homepageTitle || i18n.t("home.metaTitle");
  const description = settings?.homepageDescription || i18n.t("home.metaDescription");
  const base = settings?.canonicalBase || siteUrl;
  const ogDescription = settings?.defaultOgDescription || description;
  const ogTitle = settings?.defaultOgTitle || title;
  const ogImage = settings?.defaultOgImage || DEFAULT_OG_IMAGE.url;
  const verification = settings?.gscVerificationToken;
  const pathname = i18n.pathname || "/";
  const languages = Object.fromEntries(
    locales.map((code) => [code, absoluteLocalizedUrl(pathname, code, base)]),
  );
  languages["x-default"] = absoluteLocalizedUrl(pathname, "en", base);
  const currentUrl = absoluteLocalizedUrl(pathname, i18n.locale, base);

  return {
    metadataBase: new URL(base),
    title: {
      default: title,
      template: settings ? titleTemplateForNext(settings) : `%s · ${resolvedName}`,
    },
    description,
    applicationName: resolvedName,
    alternates: {
      canonical: currentUrl,
      languages,
    },
    ...(settings?.faviconUrl ? { icons: { icon: settings.faviconUrl } } : {}),
    // Search engine ownership checks: Google token from SEO settings, Bing
    // (msvalidate.01) and Yandex from env vars. Each is a public meta tag.
    ...(verification || process.env.BING_SITE_VERIFICATION || process.env.YANDEX_SITE_VERIFICATION
      ? {
          verification: {
            ...(verification ? { google: verification } : {}),
            ...(process.env.YANDEX_SITE_VERIFICATION ? { yandex: process.env.YANDEX_SITE_VERIFICATION } : {}),
            ...(process.env.BING_SITE_VERIFICATION
              ? { other: { "msvalidate.01": process.env.BING_SITE_VERIFICATION } }
              : {}),
          },
        }
      : {}),
    robots: noIndex
      ? { index: false, follow: false, nocache: true }
      : settings?.indexDefault === false
        ? { index: false, follow: false }
        : {
            index: true,
            follow: true,
            googleBot: {
              index: true,
              follow: true,
              "max-image-preview": "large",
              "max-snippet": -1,
            },
          },
    openGraph: {
      title: ogTitle,
      description: ogDescription,
      url: currentUrl,
      siteName: resolvedName,
      type: "website",
      locale: localeOg(i18n.locale),
      images: [
        ogImage === DEFAULT_OG_IMAGE.url
          ? { ...DEFAULT_OG_IMAGE, alt: resolvedName }
          : { url: ogImage, alt: resolvedName },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: ogTitle,
      description: ogDescription,
      images: [ogImage],
    },
  };
}

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [settings, legalSettings, i18n] = await Promise.all([
    safeSettings(),
    safeLegalSettings(),
    getI18n(),
  ]);
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const siteJsonLd = settings ? buildSiteJsonLd(settings) : null;
  const ga4 = settings?.ga4MeasurementId;
  const ga4Enabled = Boolean(ga4 && /^G-[A-Z0-9]{6,}$/i.test(ga4) && !noIndex);
  const consentVersion = legalSettings.cookieConsentVersion;
  const descriptor = localeDescriptors[i18n.locale];

  return (
    <html
      lang={descriptor.htmlLang}
      dir={descriptor.dir}
      className={manrope.variable}
      suppressHydrationWarning
    >
      <body>
        {/* Applies the persisted admin-only theme before the first paint. The
            storefront never receives the attribute. */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `(function(){try{var p=location.pathname;if(!/^\\/(?:[a-z]{2}\\/)?admin(?:\\/|$)/.test(p))return;var s=localStorage.getItem("es_admin_theme");var d=s==="dark"||(s!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.setAttribute("data-admin-theme",d?"dark":"light")}catch(e){}})()`,
          }}
        />
        <I18nProvider
          locale={i18n.locale}
          dir={i18n.dir}
          dictionary={i18n.dictionary}
        >
          <a className="skip-link" href="#main">
            {i18n.t("common.skipToContent")}
          </a>
          {siteJsonLd ? (
            <script
              type="application/ld+json"
              nonce={nonce}
              dangerouslySetInnerHTML={{ __html: siteJsonLd }}
            />
          ) : null}
          <SiteChrome header={<SiteHeader />} footer={<SiteFooter />}>
            {children}
          </SiteChrome>
          <Ga4Loader
            measurementId={ga4Enabled && ga4 ? ga4 : ""}
            consentVersion={consentVersion}
            nonce={nonce}
          />
          <AnalyticsTracker consentVersion={consentVersion} />
          <ConsentManager consentVersion={consentVersion} />
        </I18nProvider>
      </body>
    </html>
  );
}
