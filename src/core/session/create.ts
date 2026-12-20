// Turns a parse result into a stored-shape session: meta row, corpus and a fresh review state.

import type { Conversation, ParseResult } from "../../contracts/items";
import type { TagDef } from "../../contracts/review";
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
  /** Failure tags the review starts with, in key order. */
  tags?: TagDef[];
}): Session {
  const { id, name, now, result, markedBy, sample, tags } = input;
  const items = assignIds(result.items);
  const conversations: Record<string, Conversation> = {};
  for (const conversation of result.conversations) conversations[conversation.id] = conversation;

  const state = initialReviewState(id);
  const first = items[0];
  if (first) state.cursor = first.id;
  if (tags && tags.length > 0) state.tags = tags;

  return {
    meta: {
      id,
      name,
      createdAt: now,
      updatedAt: now,
      format: result.format,
      ...(markedBy !== undefined && { markedBy }),
      ...(sample !== undefined && { sample }),
      ...(tags && tags.length > 0 && { tagNames: tags.map((tag) => tag.name) }),
      counts: { total: items.length, reviewed: 0, good: 0, bad: 0, parked: 0, commented: 0 },
    },
    corpus: {
      sessionId: id,
      items,
      conversations,
      warnings: result.warnings,
      ...(result.scoring ? { scoring: result.scoring } : {}),
    },
    state,
  };
}

/**
 * Tag names typed one per line: trimmed, empty lines dropped, and a name that repeats another
 * in any case kept once, as the review treats tag names.
 */
export function parseTagList(text: string): string[] {
  const names: string[] = [];
  const seen = new Set<string>();
  for (const line of text.split("\n")) {
    const name = line.trim();
    const key = name.toLowerCase();
    if (name === "" || seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
}

export function suggestName(result: ParseResult, fileName?: string): string {
  // The round's own name is what its scores cite; a file name is often just "round.json".
  if (result.scoring) return `Scoring round ${result.scoring.round}`;
  if (fileName) {
    const dot = fileName.lastIndexOf(".");
    const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
    if (stem) return stem;
  }
  const only = result.conversations.length === 1 ? result.conversations[0] : undefined;
  if (only?.title) return only.title;
  return "Pasted history";
}
