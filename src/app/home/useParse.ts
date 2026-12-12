// Parses what the visitor gave the input panel. Parsing is synchronous and a big file takes
// a moment, so it runs in a timer after the "reading" state has painted.

import { useEffect, useState } from "react";

import type { ParseOutcome } from "../../contracts/items";
import { parseInput } from "../../core/parse/index";

/** One version of the input. A new `seq` means new text: results for an older one are stale. */
export interface Source {
  seq: number;
  text: string;
  fileName?: string;
  /** Set when the text is too long for the textarea; the panel shows a compact row instead. */
  large?: { label: string; size: number };
  /** Typing waits for a pause; a file or a paste is read at once. */
  debounce: boolean;
}

const TYPING_PAUSE_MS = 300;

export const hasText = (text: string) => /\S/.test(text);

export function useParse(source: Source): { outcome: ParseOutcome | null; reading: boolean } {
  const [parsed, setParsed] = useState<{ seq: number; outcome: ParseOutcome } | null>(null);

  useEffect(() => {
    if (!hasText(source.text)) return;
    let frame: number | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => setParsed({ seq: source.seq, outcome: parseInput(source.text, source.fileName) });
    if (source.debounce) {
      timer = setTimeout(run, TYPING_PAUSE_MS);
    } else {
      // A timer set inside an animation frame fires after that frame is painted.
      frame = requestAnimationFrame(() => {
        timer = setTimeout(run, 0);
      });
    }
    return () => {
      if (frame !== undefined) cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [source]);

  const filled = hasText(source.text);
  const outcome = filled && parsed?.seq === source.seq ? parsed.outcome : null;
  return { outcome, reading: filled && outcome === null };
}
