import type { Metadata } from "next";
import { siteUrl } from "@/lib/config";
import { absoluteLocalizedUrl, languageAlternates } from "./config";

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
 */
export async function localizedMetadata({
  path,
  title,
  description,
  absoluteTitle = false,
  robots,
  openGraph,
}: LocalizedMetadataInput): Promise<Metadata> {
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

  return {
    ...(resolvedTitle !== undefined ? { title: resolvedTitle } : {}),
    ...(description ? { description } : {}),
    alternates: {
      canonical: absoluteLocalizedUrl(path, "en", siteUrl),
      languages,
    },
    ...(robots ? { robots } : {}),
    ...(openGraph ? { openGraph } : {}),
  };
}
