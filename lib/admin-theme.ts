/**
 * Shared, framework-free helpers for the admin-only colour scheme. Keeping the
 * resolution rules here lets the inline pre-paint initializer, the toggle and
 * the tests agree on one source of truth.
 */

export const ADMIN_THEME_STORAGE_KEY = "es_admin_theme";
export const ADMIN_THEME_ATTRIBUTE = "data-admin-theme";

export type AdminTheme = "light" | "dark";

/** Persisted choice wins; otherwise follow the operating-system preference. */
export function resolveAdminTheme(
  stored: string | null | undefined,
  prefersDark: boolean,
): AdminTheme {
  if (stored === "light" || stored === "dark") return stored;
  return prefersDark ? "dark" : "light";
}

/** True for `/admin` and `/<locale>/admin` paths, matching SiteChrome. */
export function isAdminThemePath(pathname: string): boolean {
  return /^\/(?:[a-z]{2}\/)?admin(?:\/|$)/.test(pathname);
}
