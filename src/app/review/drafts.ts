// Comments being written, one per item, kept until they are saved or cancelled: opening another
// item or reloading the page must not lose what the reviewer typed.

import { APP_NAME } from "../../brand";
import type { Field } from "./selection";

export type Draft = { field: Field; body: string; suggestion: string; forbid: boolean } & (
  | { mode: "new"; start: number; end: number }
  | { mode: "edit"; commentId: string }
);

/** By item id. */
export type Drafts = Record<string, Draft>;

const keyFor = (sessionId: string) => `${APP_NAME}:drafts:${sessionId}`;

export function withDraft(drafts: Drafts, itemId: string, draft: Draft): Drafts {
  return { ...drafts, [itemId]: draft };
}

export function withoutDraft(drafts: Drafts, itemId: string): Drafts {
  if (!(itemId in drafts)) return drafts;
  return Object.fromEntries(Object.entries(drafts).filter(([id]) => id !== itemId));
}

export function readDrafts(storage: () => Storage, sessionId: string): Drafts {
  try {
    const parsed: unknown = JSON.parse(storage().getItem(keyFor(sessionId)) ?? "{}");
    if (typeof parsed !== "object" || parsed === null) return {};
    const drafts: Drafts = {};
    for (const [itemId, value] of Object.entries(parsed)) {
      if (isDraft(value)) drafts[itemId] = value;
    }
    return drafts;
  } catch {
    return {};
  }
}

export function writeDrafts(storage: () => Storage, sessionId: string, drafts: Drafts): void {
  try {
    if (Object.keys(drafts).length === 0) storage().removeItem(keyFor(sessionId));
    else storage().setItem(keyFor(sessionId), JSON.stringify(drafts));
  } catch {
    /* storage blocked or full: the drafts last for this visit */
  }
}

/** Removes a deleted session's drafts: they quote the chat text. */
export function discardDrafts(storage: () => Storage, sessionId: string): void {
  try {
    storage().removeItem(keyFor(sessionId));
  } catch {
    /* storage blocked: there is nothing to remove */
  }
}

function isDraft(value: unknown): value is Draft {
  if (typeof value !== "object" || value === null) return false;
  const d = value as Record<string, unknown>;
  if (d.field !== "prompt" && d.field !== "response") return false;
  if (typeof d.body !== "string" || typeof d.suggestion !== "string" || typeof d.forbid !== "boolean") return false;
  if (d.mode === "new") return Number.isInteger(d.start) && Number.isInteger(d.end);
  return d.mode === "edit" && typeof d.commentId === "string";
}
