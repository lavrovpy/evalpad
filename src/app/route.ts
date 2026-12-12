// Hash routing, by hand: three routes do not need a library, and a hash route needs no
// server rewrite on GitHub Pages.

import { useSyncExternalStore } from "react";

export type Route =
  | { screen: "home" }
  | { screen: "review"; sessionId: string }
  | { screen: "export"; sessionId: string };

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [head, id, tail] = parts;
  if (head === "s" && id) {
    const sessionId = decodeURIComponent(id);
    return tail === "export" ? { screen: "export", sessionId } : { screen: "review", sessionId };
  }
  return { screen: "home" };
}

export function hrefFor(route: Route): string {
  if (route.screen === "home") return "#/";
  const base = `#/s/${encodeURIComponent(route.sessionId)}`;
  return route.screen === "export" ? `${base}/export` : base;
}

export function navigate(route: Route): void {
  window.location.hash = hrefFor(route);
}

const subscribe = (onChange: () => void) => {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
};

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
