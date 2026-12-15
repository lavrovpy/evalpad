import { useCallback, useSyncExternalStore } from "react";

import { APP_NAME } from "../../brand";

/** `formatted` reads a response's Markdown in place; `source` shows every marker. */
export type ResponseView = "formatted" | "source";

const KEY = `${APP_NAME}:response-view`;
const listeners = new Set<() => void>();
let current: ResponseView | null = null;

function stored(): ResponseView {
  try {
    return localStorage.getItem(KEY) === "source" ? "source" : "formatted";
  } catch {
    return "formatted";
  }
}

const read = (): ResponseView => (current ??= stored());

const subscribe = (onChange: () => void) => {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
};

/** One choice for every response of every session, kept across visits. */
export function useResponseView(): [ResponseView, (view: ResponseView) => void] {
  const view = useSyncExternalStore(subscribe, read);
  const set = useCallback((next: ResponseView) => {
    current = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* storage blocked: the choice lasts for this visit */
    }
    listeners.forEach((listener) => listener());
  }, []);
  return [view, set];
}
