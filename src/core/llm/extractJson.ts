// Tolerant JSON extraction for model replies that wrap the JSON in prose or a code fence.

import { LlmError } from "../../contracts/llm";

const FENCE = /```[^\n`]*\n?([\s\S]*?)```/;

/**
 * Every caller expects an object, so an object wins over a list found first: prose or a fence
 * can hold a bracketed list ("Items [1, 2]: {...}") that is valid JSON too. A list is returned
 * only when the reply holds no object outside one, and nothing inside a parsed list (an object
 * in it, or braces in one of its strings) is taken as the reply.
 */
export function extractJson(text: string): unknown {
  const whole = tryParse(text);
  if (whole.ok) return whole.value;

  let list: unknown;
  const fenced = FENCE.exec(text)?.[1];
  if (fenced !== undefined) {
    const inFence = tryParse(fenced);
    if (inFence.ok && isObject(inFence.value)) return inFence.value;
    if (inFence.ok && Array.isArray(inFence.value)) list = inFence.value;
  }

  for (let start = 0; start < text.length; start++) {
    const open = text[start];
    if (open !== "{" && open !== "[") continue;
    const end = balancedEnd(text, start);
    if (end === -1) continue;
    const found = tryParse(text.slice(start, end + 1));
    if (!found.ok) continue;
    if (isObject(found.value)) return found.value;
    list ??= found.value;
    start = end;
  }
  if (list !== undefined) return list;

  throw new LlmError("bad-output", "The model's reply did not contain JSON.");
}

function isObject(value: unknown): boolean {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
