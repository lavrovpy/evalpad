// The review screen's keyboard map (UI.md, Keyboard). Which element has focus is the
// screen's business; this only reads the key and its modifiers.

export type Command =
  | { type: "good" }
  | { type: "bad" }
  | { type: "notSure" }
  | { type: "tag"; index: number }
  | { type: "newTag" }
  | { type: "note" }
  | { type: "comment" }
  | { type: "next" }
  | { type: "prev" }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "search" }
  | { type: "guide" }
  | { type: "export" };

export interface KeyInput {
  key: string;
  shiftKey: boolean;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
}

const PLAIN: Record<string, Command> = {
  g: { type: "good" },
  b: { type: "bad" },
  s: { type: "notSure" },
  t: { type: "newTag" },
  n: { type: "note" },
  c: { type: "comment" },
  j: { type: "next" },
  arrowright: { type: "next" },
  k: { type: "prev" },
  arrowleft: { type: "prev" },
  z: { type: "undo" },
  "/": { type: "search" },
  e: { type: "export" },
};

export function commandFor({ key, shiftKey, metaKey, ctrlKey, altKey }: KeyInput): Command | null {
  const lower = key.toLowerCase();
  if (altKey) return null;
  if (metaKey || ctrlKey) {
    if (lower !== "z") return null;
    return shiftKey ? { type: "redo" } : { type: "undo" };
  }
  // "?" needs Shift on most layouts and not on some, so its Shift state is not read.
  if (key === "?") return { type: "guide" };
  if (shiftKey) return lower === "z" ? { type: "redo" } : null;
  if (/^[1-9]$/.test(key)) return { type: "tag", index: Number(key) - 1 };
  return PLAIN[lower] ?? null;
}
