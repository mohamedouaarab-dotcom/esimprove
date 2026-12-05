"use client";

import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";
import {
  ADMIN_THEME_ATTRIBUTE,
  ADMIN_THEME_STORAGE_KEY,
  resolveAdminTheme,
  type AdminTheme,
} from "@/lib/admin-theme";
import { AdminIcon } from "./admin-icons";

const listeners = new Set<() => void>();

function systemTheme(): AdminTheme {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return "light";
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function storedTheme(): string | null {
  try {
    return window.localStorage.getItem(ADMIN_THEME_STORAGE_KEY);
  } catch {
    return null;
  }
}

function currentTheme(): AdminTheme {
  return resolveAdminTheme(storedTheme(), systemTheme() === "dark");
}

function applyTheme(theme: AdminTheme): void {
  document.documentElement.setAttribute(ADMIN_THEME_ATTRIBUTE, theme);
}

function emit(): void {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  const media = window.matchMedia?.("(prefers-color-scheme: dark)");
  media?.addEventListener("change", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
    media?.removeEventListener("change", listener);
  };
}

function getSnapshot(): AdminTheme {
  return currentTheme();
}

function getServerSnapshot(): AdminTheme {
  return "light";
}

/**
 * Toggles the admin-only colour scheme. The persisted value is read before
 * paint by the inline initializer in the root layout, so this component only
 * mirrors that state and writes changes back.
 */
export function AdminThemeToggle() {
  const theme = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  // Re-apply after React's development remount clears the attribute set by the
  // inline initializer. This is a no-op in production.
  useLayoutEffect(() => {
    applyTheme(currentTheme());
  }, []);

  const toggle = useCallback(() => {
    const next: AdminTheme = getSnapshot() === "dark" ? "light" : "dark";
    try {
      window.localStorage.setItem(ADMIN_THEME_STORAGE_KEY, next);
    } catch {
      // A blocked storage API must not break the toggle.
    }
    applyTheme(next);
    emit();
  }, []);

  return (
    <button
      type="button"
      className="as-icon-button as-theme-toggle"
      onClick={toggle}
      aria-label="Toggle dark mode"
      aria-pressed={theme === "dark"}
      title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
    >
      <span className="as-theme-icon as-theme-icon-light" aria-hidden="true">
        <AdminIcon name="moon" size={20} />
      </span>
      <span className="as-theme-icon as-theme-icon-dark" aria-hidden="true">
        <AdminIcon name="sun" size={20} />
      </span>
    </button>
  );
}
