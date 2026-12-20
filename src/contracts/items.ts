// What a paste or a file becomes: conversations and items. An item is one prompt with
// the response to it. Every string here is the user's own text, verbatim: no parser
// trims inside it, rewrites it or normalises it.

import type { ScoringRound } from "./scoring";

export type SourceFormat =
  | "claude-code-jsonl"
  | "chatgpt-export"
  | "openai-messages"
  | "csv"
  | "plain-text"
  /** Free-form text whose prompts and responses a model located (core/assist). */
  | "model-marked"
  /** An evalpad scoring round: sentences to score, not prompts and responses (contracts/scoring). */
  | "scoring-round";

/** A tool call or its result, kept as context beside the response. */
export interface ToolEvent {
  kind: "call" | "result";
  /** The tool's name. For a result: the name of the call it answers, "" when unknown. */
  name: string;
  /** The call's arguments or the result's text, cut to TOOL_TEXT_MAX characters. */
  text: string;
  truncated?: boolean;
}

export const TOOL_TEXT_MAX = 2000;

export interface Conversation {
  id: string;
  title?: string;
  /** The system prompt, when the source carries one. */
  system?: string;
  model?: string;
  /** ISO 8601. */
  startedAt?: string;
}

/** An item as a parser produces it. The session gives it an id and a number. */
export interface ItemDraft {
  prompt: string;
  response: string;
  conversationId?: string;
  /** 0-based position among the items of its conversation. Earlier turns are the items before it. */
  turn?: number;
  /** Tool calls and results between the prompt and the end of the response, in order. */
  tools?: ToolEvent[];
  /** ISO 8601, of the prompt. */
  timestamp?: string;
  model?: string;
  /** The id the source gave the item. A scoring round's scores cite items by it. */
  sourceId?: string;
}

export interface Item extends ItemDraft {
  /**
   * A hash of the prompt and the response, so the same exchange keeps its id when the
   * same history is imported again. A repeated exchange gets a "-2", "-3" suffix.
   */
  id: string;
  /** 1-based position in the session. The export cites items as "#12". */
  n: number;
}

export type ParseWarningCode =
  /** A prompt with no assistant text after it. */
  | "prompt-without-response"
  /**
   * Assistant text with no prompt the parser could show before it, such as the answer to a
   * message that held only an image; `count` says how many answers.
   */
  | "response-without-prompt"
  /** A line or record that is not valid for the format; `count` says how many. */
  | "bad-record"
  /** Content the parser cannot show, such as images; `count` says how many. */
  | "unsupported-content"
  /** The input was cut at a size or count limit. */
  | "truncated"
  /** A span the model marked that the app refused (model-marked only). */
  | "refused-mark";

export interface ParseWarning {
  code: ParseWarningCode;
  /** One plain sentence the input screen can show as is. */
  message: string;
  count?: number;
}

export interface ParseResult {
  format: SourceFormat;
  conversations: Conversation[];
  items: ItemDraft[];
  warnings: ParseWarning[];
  /** Set for a scoring round, whose items are scored instead of reviewed. */
  scoring?: ScoringRound;
}

export interface Parser {
  format: SourceFormat;
  /** Shown to the user: "Claude Code session (JSONL)". */
  label: string;
  /**
   * How sure this parser is that the text is its format: 0 = no, 1 = certain. Must stay
   * cheap on a 50 MB input: look at the head of the text, never parse all of it.
   */
  detect(text: string, fileName?: string): number;
  /** Never throws on bad input: returns no items and a warning instead. */
  parse(text: string, fileName?: string): ParseResult;
}

export type ParseOutcome =
  | { ok: true; result: ParseResult; parserLabel: string }
  /** `empty`: nothing but whitespace. `unrecognized`: no parser found prompts and responses. */
  | { ok: false; reason: "empty" | "unrecognized"; hint: string };
