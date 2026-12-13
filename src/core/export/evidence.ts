// Evidence is the one view of a session that every export is built from: the Markdown, the
// JSON bundle and the prompt for model-written instructions. Building them from the same
// object is what keeps them from disagreeing.

import type {
  Evidence,
  EvidenceComment,
  EvidenceItem,
  FailurePattern,
} from "../../contracts/export";
import type { Item } from "../../contracts/items";
import type { Comment, Review, ReviewCounts, TagDef, Verdict } from "../../contracts/review";
import type { Session } from "../../contracts/session";
import { hashText } from "../hash";
import { isLive } from "../review/anchor";
import { conversationIndex, placeInConversation, type ConversationIndex } from "../session/conversation";

export function buildEvidence(session: Session): Evidence {
  const { corpus, state, meta } = session;
  const counts: ReviewCounts = {
    total: corpus.items.length,
    reviewed: 0,
    good: 0,
    bad: 0,
    parked: 0,
    commented: 0,
  };
  const bad: EvidenceItem[] = [];
  const goodWithNotes: EvidenceItem[] = [];
  const conversations = conversationIndex(corpus.items);
  // Patterns group by tag id, not name: a rename can leave two tags with one name.
  const itemsByTag = new Map<string, number[]>();

  for (const item of sortByNumber(corpus.items)) {
    const review = state.reviews[item.id];
    if (!review) continue;
    const verdict = labelOf(review);
    const note = noteOf(review);
    if (review.parked) counts.parked++;
    if (verdict) counts.reviewed++;
    if (verdict === "good") counts.good++;
    if (verdict === "bad") counts.bad++;
    if (review.comments.length > 0 || note !== undefined) counts.commented++;

    if (verdict === "bad") {
      bad.push(evidenceItem(session, conversations, item, review, "bad"));
      for (const tagId of new Set(review.tags)) {
        itemsByTag.set(tagId, [...(itemsByTag.get(tagId) ?? []), item.n]);
      }
    } else if (verdict === "good" && (review.comments.length > 0 || note !== undefined)) {
      goodWithNotes.push(evidenceItem(session, conversations, item, review, "good"));
    }
  }

  const target = state.target?.trim();
  return {
    sessionName: meta.name,
    format: meta.format,
    counts,
    order: state.view.order,
    // The order now is not necessarily the order the reviewer worked in, so any ranking the
    // session has is named: the reviewer may have followed it.
    ...(state.ranking ? { rankedBy: state.ranking.source } : {}),
    ...(target ? { target } : {}),
    patterns: failurePatterns(itemsByTag, state.tags),
    untagged: bad.filter((b) => b.tags.length === 0).map((b) => b.n),
    bad,
    goodWithNotes,
  };
}

/** How many good items the instruction writer is sent; only those count in the fingerprint. */
export const GOOD_ITEMS_SENT = 5;

/** Saved with model instructions written since the fingerprint counted good items. */
export const EVIDENCE_HASH_VERSION = 2;

/**
 * A fingerprint of what instructions are written from. Times, ids of comments and the
 * queue view are left out, so relabelling the same way gives the same hash and saved
 * model instructions stay fresh. The earlier turns are left out too: the model that writes
 * instructions is not sent them, and a review labelled before the export carried them
 * keeps its hash. Tool calls are left out for the same reasons. The reviewer's words on
 * the good items that are sent count from version 2; a review with none keeps the hash it
 * had before. Instructions saved with no version are compared by the version-1 hash.
 */
export function evidenceHash(evidence: Evidence, version: number = EVIDENCE_HASH_VERSION): string {
  const sent = version >= 2 ? evidence.goodWithNotes.slice(0, GOOD_ITEMS_SENT) : [];
  const good = sent.map((item) => ({
    n: item.n,
    note: item.note ?? null,
    comments: item.comments.map((c) => ({ field: c.field, body: c.body, suggestion: c.suggestion ?? null })),
  }));
  return hashText(
    stableJson({
      target: evidence.target ?? null,
      patterns: evidence.patterns,
      bad: evidence.bad.map(({ earlier: _earlier, tools: _tools, ...hashed }) => hashed),
      ...(good.length > 0 ? { good } : {}),
    }),
  );
}

/** "Not sure" is not a label: a parked item counts as neither good nor bad, whatever else it carries. */
export function labelOf(review: Review): Verdict | undefined {
  return review.parked ? undefined : review.verdict;
}

export function noteOf(review: Review): string | undefined {
  const note = review.note?.trim();
  return note ? note : undefined;
}

/**
 * Tag names in the order of the session's tag list, not the order they were applied, so
 * the same labels always read the same way. Ids of deleted tags are skipped.
 */
export function tagNamesOf(review: Review, tags: TagDef[]): string[] {
  return tags.filter((t) => review.tags.includes(t.id)).map((t) => t.name);
}

/** The prompt's comments first, then the response's, each in text order. */
export function sortedComments(review: Review): Comment[] {
  return [...review.comments].sort(byPosition);
}

function evidenceItem(
  session: Session,
  conversations: ConversationIndex,
  item: Item,
  review: Review,
  verdict: Verdict,
): EvidenceItem {
  const conversation = item.conversationId
    ? session.corpus.conversations[item.conversationId]
    : undefined;
  const note = noteOf(review);
  const earlier = placeInConversation(conversations, item).earlier.map(({ prompt, response }) => ({
    prompt,
    response,
  }));
  return {
    n: item.n,
    id: item.id,
    prompt: item.prompt,
    response: item.response,
    verdict,
    tags: tagNamesOf(review, session.state.tags),
    ...(note !== undefined ? { note } : {}),
    comments: sortedComments(review).map((c) => evidenceComment(item, c)),
    ...(conversation?.title ? { conversationTitle: conversation.title } : {}),
    ...(conversation?.system ? { system: conversation.system } : {}),
    ...(item.tools && item.tools.length > 0 ? { tools: item.tools } : {}),
    ...(earlier.length > 0 ? { earlier } : {}),
  };
}

export function evidenceComment(item: Item, comment: Comment): EvidenceComment {
  const orphaned = !isLive(comment, comment.field === "prompt" ? item.prompt : item.response);
  return {
    field: comment.field,
    quote: comment.quote,
    body: comment.body,
    ...(comment.suggestion ? { suggestion: comment.suggestion } : {}),
    ...(comment.forbid ? { forbid: true } : {}),
    ...(orphaned ? { orphaned: true } : {}),
  };
}

function byPosition(a: Comment, b: Comment): number {
  if (a.field !== b.field) return a.field === "prompt" ? -1 : 1;
  return a.start - b.start || a.end - b.end;
}

function failurePatterns(itemsByTag: Map<string, number[]>, tags: TagDef[]): FailurePattern[] {
  const patterns: FailurePattern[] = [];
  for (const t of tags) {
    const items = itemsByTag.get(t.id);
    if (!items) continue;
    const fix = t.fix?.trim();
    patterns.push({ tag: t.name, ...(fix ? { fix } : {}), count: items.length, items });
  }
  return patterns.sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag, "en"));
}

function sortByNumber(items: Item[]): Item[] {
  return [...items].sort((a, b) => a.n - b.n);
}

function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}
