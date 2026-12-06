import type { Metadata } from "next";
import { siteName, siteUrl } from "@/lib/config";
import { absoluteLocalizedUrl, languageAlternates, localeOg } from "./config";
import { getLocale } from "./server";

/** Site-wide social card; resolved to an absolute URL through `metadataBase`. */
export const DEFAULT_OG_IMAGE = { url: "/og.png", width: 1200, height: 630 } as const;

type OgImages = NonNullable<NonNullable<Metadata["openGraph"]>["images"]>;

interface LocalizedMetadataInput {
  path: string;
  title?: string;
  description?: string;
  absoluteTitle?: boolean;
  robots?: Metadata["robots"];
  openGraph?: Metadata["openGraph"];
}

/**
 * Builds page metadata for the active locale.
 *
 * Canonical always points at the English (unprefixed) URL regardless of locale.
 * Product data is English-only across all locales, so localized pages must
 * defer to English as the canonical to avoid "Duplicate without user-selected
 * canonical" in GSC. Hreflang tags still cover all four locales so Google can
 * serve the right language variant to each user.
 *
 * Open Graph and Twitter tags are emitted per page: a page-level `openGraph`
 * replaces the root layout's object wholesale, so anything left out here would
 * fall back to nothing (or, without any openGraph, to the homepage's title).
 */
export async function localizedMetadata({
  path,
  title,
  description,
  absoluteTitle = false,
  robots,
  openGraph,
}: LocalizedMetadataInput): Promise<Metadata> {
  const locale = await getLocale();
  const resolvedTitle =
    title === undefined
      ? undefined
      : absoluteTitle
        ? ({ absolute: title } satisfies Metadata["title"])
        : title;

  const languages: Record<string, string> = Object.fromEntries(
    languageAlternates.map((descriptor) => [
      descriptor.htmlLang,
      absoluteLocalizedUrl(path, descriptor.code, siteUrl),
    ]),
  );
  languages["x-default"] = absoluteLocalizedUrl(path, "en", siteUrl);

  const images: OgImages = openGraph?.images ?? [{ ...DEFAULT_OG_IMAGE, alt: siteName }];
  const socialTitle = title === undefined ? undefined : absoluteTitle ? title : `${title} · ${siteName}`;

  return {
    ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
    ...(description ? { description } : {}),
    alternates: {
      canonical: absoluteLocalizedUrl(path, "en", siteUrl),
      languages,
    },
    ...(robots ? { robots } : {}),
    openGraph: {
      type: "website",
      siteName,
      locale: localeOg(locale),
      url: absoluteLocalizedUrl(path, locale, siteUrl),
      ...(socialTitle ? { title: socialTitle } : {}),
      ...(description ? { description } : {}),
      ...openGraph,
      images,
    },
    twitter: {
      card: "summary_large_image",
      ...(socialTitle ? { title: socialTitle } : {}),
      ...(description ? { description } : {}),
      images,
    },
  };
}
