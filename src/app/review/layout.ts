import { useSyncExternalStore } from "react";

/** Below this width the review screen is one column. review.css uses the same breakpoint. */
const NARROW = "(max-width: 899px)";

const subscribe = (onChange: () => void) => {
  const query = window.matchMedia(NARROW);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
};

const isNarrow = () => window.matchMedia(NARROW).matches;

export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, isNarrow);
}
