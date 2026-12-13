// What leaves the app: Markdown for an agent and JSON for programs. Both are built from the
// same Evidence, so they cannot disagree.

import type { SourceFormat, ToolEvent } from "./items";
import type { DraftCheck } from "./llm";
import type { ReviewCounts, Verdict } from "./review";

export const EXPORT_VERSION = 1;

/** A reviewer's comment as evidence: the verbatim passage and what the reviewer said about it. */
export interface EvidenceComment {
  field: "prompt" | "response";
  quote: string;
  body: string;
  suggestion?: string;
  forbid?: boolean;
  /** The quote is no longer in the text. Exported, and marked as such. */
  orphaned?: boolean;
}

/** One exchange that came before an item in its conversation. */
export interface EarlierTurn {
  prompt: string;
  response: string;
}

export interface EvidenceItem {
  n: number;
  id: string;
  prompt: string;
  response: string;
  verdict: Verdict;
  /** Tag names. */
  tags: string[];
  note?: string;
  comments: EvidenceComment[];
  conversationTitle?: string;
  system?: string;
  /** The tool calls and results of the exchange, in order. Often where an agent's failure is. */
  tools?: ToolEvent[];
  /**
   * The exchanges before this one in its conversation, oldest first. Absent for a first
   * turn and for an item that is not a turn of a conversation.
   */
  earlier?: EarlierTurn[];
}

/** One failure tag with the items that carry it. */
export interface FailurePattern {
  tag: string;
  fix?: string;
  count: number;
  /** Item numbers, ascending. */
  items: number[];
}

export interface Evidence {
  sessionName: string;
  format: SourceFormat;
  counts: ReviewCounts;
  /** How the queue was ordered: it decides what the bad share means. */
  order: "imported" | "likely-problems";
  rankedBy?: "signals" | "model";
  target?: string;
  /** By count, largest first; ties by tag name. */
  patterns: FailurePattern[];
  /** Bad items with no tag. Item numbers, ascending. */
  untagged: number[];
  /** Every bad item, by number. */
  bad: EvidenceItem[];
  /** Good items that carry a comment or a note. */
  goodWithNotes: EvidenceItem[];
}

export type Origin =
  /** Assembled from the reviewer's own words, with no model. */
  | "reviewer"
  /** Written by a model from the labeled evidence; every citation checked by the app. */
  | "model";

/** What to change and where, tied to the items that justify it. */
export interface Instruction {
  title: string;
  change: string;
  where: string;
  /** Item numbers. Never empty. */
  items: number[];
  origin: Origin;
}

/**
 * A proposed eval case. The original response is evidence of the failure, not an expected
 * output: the case says what a good answer must and must not do.
 */
export interface EvalCase {
  /** "case-012": the item number, zero-padded. */
  id: string;
  fromItem: number;
  tags: string[];
  /** The item's prompt, verbatim. */
  input: string;
  /** The exchanges that come before `input` in its conversation, oldest first. A replay sends them first. */
  earlier?: EarlierTurn[];
  system?: string;
  /** What a good answer does, as an intent for a judge. */
  intent: string;
  must: string[];
  mustNot: string[];
  /** Exact strings a good answer never contains. Each is verbatim text of the bad response. */
  forbiddenStrings: string[];
  origin: Origin;
}

export interface ModelInstructions {
  model: string;
  writtenAt: string;
  instructions: Instruction[];
  evalCases: EvalCase[];
  check: DraftCheck;
  /** A hash of the evidence they were written from. A different hash means they are stale. */
  evidenceHash: string;
  /** Which evidenceHash rule made it; absent on instructions saved before there were versions. */
  evidenceHashVersion?: number;
}

export interface MarkdownOptions {
  includeEvalCases: boolean;
  /** Longer prompts and responses are clipped, and the clip is marked. Quotes are never clipped. */
  clipAt: number;
}

export const DEFAULT_MARKDOWN_OPTIONS: MarkdownOptions = {
  includeEvalCases: true,
  clipAt: 700,
};

/** The JSON export. */
export interface ExportBundle {
  app: string;
  version: number;
  exportedAt: string;
  session: {
    name: string;
    format: SourceFormat;
    counts: ReviewCounts;
    order: "imported" | "likely-problems";
    rankedBy?: "signals" | "model";
    target?: string;
  };
  tags: { name: string; fix?: string; count: number }[];
  /** Every item the reviewer touched: a verdict, a parked flag, a note or a comment. */
  items: {
    n: number;
    id: string;
    prompt: string;
    response: string;
    verdict: Verdict | null;
    parked: boolean;
    tags: string[];
    note?: string;
    comments: (EvidenceComment & { start: number; end: number })[];
    tools?: ToolEvent[];
  }[];
  instructions: Instruction[];
  evalCases: EvalCase[];
  /**
   * Set when a model wrote the instructions and the reviewer changed labels afterwards. They
   * were checked again against the labels at export, and what no longer held was removed.
   */
  labelsChangedAfterInstructions?: true;
}
