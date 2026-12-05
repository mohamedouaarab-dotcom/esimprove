import { describe, expect, it } from "vitest";
import {
  ADMIN_THEME_ATTRIBUTE,
  ADMIN_THEME_STORAGE_KEY,
  isAdminThemePath,
  resolveAdminTheme,
} from "@/lib/admin-theme";

describe("admin theme", () => {
  it("uses a dedicated attribute and storage key", () => {
    expect(ADMIN_THEME_ATTRIBUTE).toBe("data-admin-theme");
    expect(ADMIN_THEME_STORAGE_KEY).toBe("es_admin_theme");
  });

  it("prefers a valid persisted choice over the system preference", () => {
    expect(resolveAdminTheme("dark", false)).toBe("dark");
    expect(resolveAdminTheme("light", true)).toBe("light");
  });

  it("falls back to the system preference for missing or invalid values", () => {
    expect(resolveAdminTheme(null, true)).toBe("dark");
    expect(resolveAdminTheme(undefined, false)).toBe("light");
    expect(resolveAdminTheme("sepia", true)).toBe("dark");
  });

  it("only applies the theme on admin routes", () => {
    expect(isAdminThemePath("/admin")).toBe(true);
    expect(isAdminThemePath("/admin/analytics")).toBe(true);
    expect(isAdminThemePath("/en/admin")).toBe(true);
    expect(isAdminThemePath("/fr/admin/orders")).toBe(true);
    expect(isAdminThemePath("/")).toBe(false);
    expect(isAdminThemePath("/administrator")).toBe(false);
    expect(isAdminThemePath("/plans/admin")).toBe(false);
  });
});
