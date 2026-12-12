// Turns a parse result into a stored-shape session: meta row, corpus and a fresh review state.

import type { Conversation, ParseResult } from "../../contracts/items";
import type { Session } from "../../contracts/session";
import { initialReviewState } from "../review/initialState";
import { assignIds } from "./ids";

export function createSession(input: {
  id: string;
  name: string;
  now: string;
  result: ParseResult;
  markedBy?: string;
  sample?: boolean;
}): Session {
  const { id, name, now, result, markedBy, sample } = input;
  const items = assignIds(result.items);
  const conversations: Record<string, Conversation> = {};
  for (const conversation of result.conversations) conversations[conversation.id] = conversation;

  const state = initialReviewState(id);
  const first = items[0];
  if (first) state.cursor = first.id;

  return {
    meta: {
      id,
      name,
      createdAt: now,
      updatedAt: now,
      format: result.format,
      ...(markedBy !== undefined && { markedBy }),
      ...(sample !== undefined && { sample }),
      counts: { total: items.length, reviewed: 0, good: 0, bad: 0, parked: 0, commented: 0 },
    },
    corpus: { sessionId: id, items, conversations, warnings: result.warnings },
    state,
  };
}

export function suggestName(result: ParseResult, fileName?: string): string {
  if (fileName) {
    const dot = fileName.lastIndexOf(".");
    const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
    if (stem) return stem;
  }
  const only = result.conversations.length === 1 ? result.conversations[0] : undefined;
  if (only?.title) return only.title;
  return "Pasted history";
}
