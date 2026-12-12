import type { Field } from "./selection";

/**
 * Whether a passage may be exported as a string a good answer must never contain: only a
 * passage of the response, and never the whole of it, which no other answer repeats exactly.
 */
export function canForbid(field: Field, start: number, end: number, text: string): boolean {
  return field === "response" && text.slice(start, end).trim() !== text.trim();
}
