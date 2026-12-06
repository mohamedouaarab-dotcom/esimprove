import type { Locale } from "./config";

type NonDefault = Exclude<Locale, "en">;

const AREAS: Record<string, Record<NonDefault, string>> = {
  global: { es: "Global", fr: "Monde", ar: "عالمي" },
  europe: { es: "Europa", fr: "Europe", ar: "أوروبا" },
  balkans: { es: "Balcanes", fr: "Balkans", ar: "البلقان" },
  caribbean: { es: "Caribe", fr: "Caraïbes", ar: "الكاريبي" },
  "north america": { es: "Norteamérica", fr: "Amérique du Nord", ar: "أمريكا الشمالية" },
  "south america": { es: "Sudamérica", fr: "Amérique du Sud", ar: "أمريكا الجنوبية" },
  asia: { es: "Asia", fr: "Asie", ar: "آسيا" },
  "central asia": { es: "Asia Central", fr: "Asie centrale", ar: "آسيا الوسطى" },
  "south asia": { es: "Asia del Sur", fr: "Asie du Sud", ar: "جنوب آسيا" },
  "south east asia": { es: "Sudeste Asiático", fr: "Asie du Sud-Est", ar: "جنوب شرق آسيا" },
  oceania: { es: "Oceanía", fr: "Océanie", ar: "أوقيانوسيا" },
  "gulf region": { es: "Región del Golfo", fr: "Région du Golfe", ar: "منطقة الخليج" },
  "middle east": { es: "Oriente Medio", fr: "Moyen-Orient", ar: "الشرق الأوسط" },
  "middle east & north africa": {
    es: "Oriente Medio y Norte de África",
    fr: "Moyen-Orient et Afrique du Nord",
    ar: "الشرق الأوسط وشمال أفريقيا",
  },
  africa: { es: "África", fr: "Afrique", ar: "أفريقيا" },
};

const AREA_COUNT: Record<NonDefault, (count: string) => string> = {
  es: (count) => `${count} zonas`,
  fr: (count) => `${count} zones`,
  ar: (count) => `${count} منطقة`,
};

/** Bundles named after a list of countries rather than an area. */
const COUNTRY_LISTS: Record<string, string[]> = {
  "ireland & uk": ["IE", "GB"],
  "china (mainland hk macao)": ["CN", "HK", "MO"],
};

const INTL: Record<NonDefault, string> = { es: "es-ES", fr: "fr-FR", ar: "ar" };

const PATTERN =
  /^(?<area>[a-z &]+?)\s*(?:\(\s*(?<n>\d+)(?<plus>\+)?\s*areas?\s*\)|-(?<n2>\d+)|(?<n3>\d+))?\s*(?:&\s*(?<extra>morocco))?$/;

function countryList(codes: string[], locale: NonDefault): string {
  const names = new Intl.DisplayNames([INTL[locale]], { type: "region" });
  const list = new Intl.ListFormat(INTL[locale], { style: "long", type: "conjunction" });
  return list.format(codes.map((code) => names.of(code) ?? code));
}

/**
 * Translates supplier multi-country bundle names ("Europe (31 areas)",
 * "Global139", "Ireland & UK"). Unknown names are returned unchanged.
 */
export function localizedBundleName(name: string, locale: Locale): string {
  if (locale === "en") return name;
  const normalized = name.trim().toLowerCase().replace(/\s+/g, " ");
  const listed = COUNTRY_LISTS[normalized];
  if (listed) return countryList(listed, locale);

  const match = PATTERN.exec(normalized);
  const area = match?.groups ? AREAS[match.groups.area.trim()] : undefined;
  if (!match?.groups || !area) return name;

  const { n, plus, n2, n3, extra } = match.groups;
  const count = n ?? n2 ?? n3;
  let label = area[locale];
  if (count) label += ` (${AREA_COUNT[locale](`${count}${plus ?? ""}`)})`;
  if (extra) {
    const morocco = new Intl.DisplayNames([INTL[locale]], { type: "region" }).of("MA") ?? "Morocco";
    label = new Intl.ListFormat(INTL[locale], { type: "conjunction" }).format([label, morocco]);
  }
  return label;
}
