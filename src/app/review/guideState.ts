// Whether the guide is open, remembered per browser. Storage can be blocked (private modes,
// embedded frames), and reading window.localStorage itself can throw, so the caller passes a
// getter and every access is guarded.

import { APP_NAME } from "../../brand";

const KEY = `${APP_NAME}:guide`;

export function readGuideOpen(storage: () => Storage): boolean {
  try {
    return storage().getItem(KEY) !== "closed";
  } catch {
    return true;
  }
}

export function writeGuideOpen(storage: () => Storage, open: boolean): void {
  try {
    storage().setItem(KEY, open ? "open" : "closed");
  } catch {
    /* the guide's state lasts for this visit */
  }
}
