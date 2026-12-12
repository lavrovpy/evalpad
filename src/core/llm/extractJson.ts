// Tolerant JSON extraction for model replies that wrap the JSON in prose or a code fence.

import { LlmError } from "../../contracts/llm";

const FENCE = /```[^\n`]*\n?([\s\S]*?)```/;

export function extractJson(text: string): unknown {
  const whole = tryParse(text);
  if (whole.ok) return whole.value;

  const fenced = FENCE.exec(text)?.[1];
  if (fenced !== undefined) {
    const inFence = tryParse(fenced);
    if (inFence.ok) return inFence.value;
  }

  for (let start = 0; start < text.length; start++) {
    const open = text[start];
    if (open !== "{" && open !== "[") continue;
    const end = balancedEnd(text, start);
    if (end === -1) continue;
    const found = tryParse(text.slice(start, end + 1));
    if (found.ok) return found.value;
  }

  throw new LlmError("bad-output", "The model's reply did not contain JSON.");
}

function tryParse(text: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Index of the bracket that closes the one at `start`, or -1. Brackets inside JSON strings do not count. */
function balancedEnd(text: string, start: number): number {
  const stack: string[] = [];
  let inString = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === "\\") i++;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === "{") stack.push("}");
    else if (ch === "[") stack.push("]");
    else if (ch === "}" || ch === "]") {
      if (stack.pop() !== ch) return -1;
      if (stack.length === 0) return i;
    }
  }
  return -1;
}
