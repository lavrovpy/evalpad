// Helpers the parsers share, so the same event is worded the same way in every format.

import type { ParseWarning, ToolEvent } from "../../contracts/items";
import { TOOL_TEXT_MAX } from "../../contracts/items";

export type Json = Record<string, unknown>;

export const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** A string field, or undefined when it is missing, empty or not a string. */
export const str = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/** Cuts at TOOL_TEXT_MAX without splitting a surrogate pair. */
export function toolEvent(kind: ToolEvent["kind"], name: string, text: string): ToolEvent {
  if (text.length <= TOOL_TEXT_MAX) return { kind, name, text };
  let end = TOOL_TEXT_MAX;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return { kind, name, text: text.slice(0, end), truncated: true };
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? `1 ${one}` : `${String(n)} ${many}`;
}

export function promptWithoutResponseWarning(count: number): ParseWarning {
  return {
    code: "prompt-without-response",
    count,
    message: plural(count, "prompt had no response and was skipped.", "prompts had no response and were skipped."),
  };
}

export function responseWithoutPromptWarning(count: number): ParseWarning {
  return {
    code: "response-without-prompt",
    count,
    message: plural(
      count,
      "response had no prompt before it and was skipped.",
      "responses had no prompt before them and were skipped.",
    ),
  };
}

/** The answer to a user turn of only images or files: it answers no prompt the reviewer can read. */
export function attachmentAnswerWarning(count: number): ParseWarning {
  return {
    code: "response-without-prompt",
    count,
    message: plural(
      count,
      "answer to a message that held only an image or a file was skipped.",
      "answers to messages that held only an image or a file were skipped.",
    ),
  };
}

export function unreadableRecordWarning(count: number): ParseWarning {
  return {
    code: "bad-record",
    count,
    message: plural(count, "record could not be read and was skipped.", "records could not be read and were skipped."),
  };
}

export function unsupportedContentWarning(count: number): ParseWarning {
  return {
    code: "unsupported-content",
    count,
    message: plural(
      count,
      "image, audio or other part cannot be shown and was left out.",
      "image, audio or other parts cannot be shown and were left out.",
    ),
  };
}
