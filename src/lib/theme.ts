"use client";

import { useSyncExternalStore } from "react";

/** The choice is "dark" (the default), "light", or "system" (follow the device). It lives in localStorage and is applied before first paint by the script in layout.tsx. */
export type ThemeChoice = "dark" | "light" | "system";
export const THEME_KEY = "afb.theme";
const listeners = new Set<() => void>();

export const readChoice = (): ThemeChoice => {
  try {
    const v = localStorage.getItem(THEME_KEY);
    return v === "light" || v === "system" ? v : "dark";
  } catch {
    return "dark";
  }
};

const resolve = (c: ThemeChoice): "dark" | "light" => (c === "system" ? (window.matchMedia("(prefers-color-scheme: light)").matches ? "light" : "dark") : c);

export function applyTheme(c: ThemeChoice) {
  document.documentElement.dataset.theme = resolve(c);
}

export function setTheme(c: ThemeChoice) {
  try {
    localStorage.setItem(THEME_KEY, c);
  } catch {
    /* storage blocked: still applies for this visit */
  }
  applyTheme(c);
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const mq = window.matchMedia("(prefers-color-scheme: light)");
  const onSystem = () => {
    if (readChoice() === "system") applyTheme("system");
    cb();
  };
  mq.addEventListener("change", onSystem);
  window.addEventListener("storage", onSystem); // another tab changed it
  return () => {
    listeners.delete(cb);
    mq.removeEventListener("change", onSystem);
    window.removeEventListener("storage", onSystem);
  };
}

export const useThemeChoice = (): ThemeChoice => useSyncExternalStore(subscribe, readChoice, () => "dark");
