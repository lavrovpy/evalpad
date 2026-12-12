import { useCallback, useSyncExternalStore } from "react";

import { APP_NAME } from "../brand";

export type Theme = "light" | "dark";

const KEY = `${APP_NAME}:theme`;
const listeners = new Set<() => void>();

const read = (): Theme => (document.documentElement.dataset.theme === "dark" ? "dark" : "light");

const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
};

/** The theme is on <html data-theme>; index.html sets it before first paint. */
export function useTheme(): [Theme, () => void] {
  const theme = useSyncExternalStore(subscribe, read);
  const toggle = useCallback(() => {
    const next: Theme = read() === "dark" ? "light" : "dark";
    if (next === "dark") document.documentElement.dataset.theme = "dark";
    else delete document.documentElement.dataset.theme;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* storage blocked: the choice lasts for this visit */
    }
    listeners.forEach((listener) => listener());
  }, []);
  return [theme, toggle];
}
