// The review screen's keyboard map (UI.md, Keyboard). Which element has focus is the
// screen's business; this only reads the key and its modifiers. A scoring round has its own
// map: the digits score, and the keys for verdicts, tags, the note and the guide do nothing.

export type Command =
  | { type: "good" }
  | { type: "bad" }
  | { type: "notSure" }
  | { type: "tag"; index: number }
  | { type: "score"; value: number }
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

export type KeyMode = "verdict" | "score";

/** Keys with no meaning in a scoring round. */
const VERDICT_ONLY: ReadonlySet<Command["type"]> = new Set(["good", "bad", "notSure", "newTag", "note", "guide"]);

export function commandFor(input: KeyInput, mode: KeyMode = "verdict"): Command | null {
  const command = verdictCommand(input);
  if (mode === "verdict" || command === null) return command;
  if (command.type === "tag") return { type: "score", value: command.index + 1 };
  return VERDICT_ONLY.has(command.type) ? null : command;
}

function verdictCommand({ key, shiftKey, metaKey, ctrlKey, altKey }: KeyInput): Command | null {
  const lower = key.toLowerCase();
  if (altKey) return null;
  if (metaKey || ctrlKey) {
    if (lower !== "z") return null;
    return shiftKey ? { type: "redo" } : { type: "undo" };
  }
  // "?", "/" and the digits need Shift on some layouts and not on others (German types /
  // as Shift+7, French AZERTY types digits with Shift), so their Shift state is not read.
  if (key === "?") return { type: "guide" };
  if (key === "/") return { type: "search" };
  if (/^[1-9]$/.test(key)) return { type: "tag", index: Number(key) - 1 };
  if (shiftKey) return lower === "z" ? { type: "redo" } : null;
  return PLAIN[lower] ?? null;
}
