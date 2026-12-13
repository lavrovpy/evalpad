// Model calls. They go from the browser straight to the provider with the visitor's own
// key. Three features use them: locating prompts and responses in free-form text, triage,
// and writing instructions. Each one takes an LlmClient, so tests pass a scripted fake.

export type ProviderKind = "anthropic" | "openai-compatible";

export interface ProviderConfig {
  kind: ProviderKind;
  apiKey: string;
  model: string;
  /** OpenAI-compatible only: the endpoint root that ends in /v1. */
  baseUrl?: string;
}

export const DEFAULT_ANTHROPIC_MODEL = "claude-opus-5-5";
export const ANTHROPIC_MODEL_CHOICES = ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5"];

/** A JSON Schema the provider can enforce: objects closed, every property required. */
export type JsonSchema = { [key: string]: unknown };

export interface JsonRequest {
  /** The task, stable across calls. */
  system: string;
  /** The material for this call. */
  user: string;
  /** The shape of the reply. Sent to the provider where it can enforce one. */
  schema: JsonSchema;
  /** A name for the schema, letters and underscores. */
  schemaName: string;
  /** How hard the model should think. Mechanical tasks use "low". */
  effort?: "low" | "medium" | "high";
  maxTokens?: number;
  signal?: AbortSignal;
}

export interface JsonResponse {
  /** The parsed reply. Not validated: the caller checks its shape and its claims. */
  value: unknown;
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
}

export interface LlmClient {
  readonly config: ProviderConfig;
  /** Rejects with an LlmError and nothing else. */
  json(request: JsonRequest): Promise<JsonResponse>;
}

export type LlmErrorKind =
  /** 401 or 403: the key is wrong or lacks access. */
  | "auth"
  | "rate-limit"
  /** The request never got an answer: offline, a blocked request, or an endpoint that refuses browser calls (CORS). */
  | "network"
  /** The model declined the request. */
  | "refusal"
  /** The reply is not the JSON that was asked for. */
  | "bad-output"
  /** The reply was cut at the token limit. */
  | "truncated"
  | "aborted"
  /** Any other HTTP error. */
  | "http";

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  readonly status?: number;

  constructor(kind: LlmErrorKind, message: string, status?: number) {
    super(message);
    this.name = "LlmError";
    this.kind = kind;
    this.status = status;
  }
}

// --- Locating prompts and responses in free-form text ---------------------------------

/**
 * Where a model says a prompt or a response is. The model never returns the text itself:
 * the app slices it out of the paste, so what the reviewer reads is always the input.
 */
export interface SpanMark {
  /** 1-based line numbers, both inclusive. */
  startLine: number;
  endLine: number;
  /**
   * Text copied character for character from the start line, when the span begins after
   * other text on that line (a speaker label, a timestamp). The span starts where it starts.
   */
  startsWith?: string;
  /** The same for the end line: the span ends where this text ends. */
  endsWith?: string;
}

export interface MarkedItem {
  prompt: SpanMark;
  response: SpanMark;
  /** True when the model says this exchange starts another chat; absent or false, it continues one. */
  newChat?: boolean;
}

export type MarkRefusalReason =
  /** A line number outside the text, or an end before a start. */
  | "bad-lines"
  /** `startsWith` or `endsWith` is not in the input where the mark says: the model changed the text. */
  | "anchor-not-found"
  /** The anchor occurs more than once where it is searched, so the app cannot tell which one is meant. */
  | "anchor-ambiguous"
  /** The span is empty or only whitespace. */
  | "empty"
  /** The response does not come after its prompt, or the item overlaps the one before it. */
  | "out-of-order";

export interface MarkRefusal {
  /** Position of the item among all the marks the model returned, across every call. */
  index: number;
  field: "prompt" | "response";
  reason: MarkRefusalReason;
  /** One plain sentence for the input screen. */
  message: string;
}

export interface ResolvedItem {
  prompt: string;
  response: string;
  newChat: boolean;
  /** Offsets into the input: `input.slice(start, end)` is the text, exactly. */
  promptSpan: { start: number; end: number };
  responseSpan: { start: number; end: number };
}

// --- Triage ------------------------------------------------------------------------------

export interface TriageProgress {
  done: number;
  total: number;
}

// --- Model-written instructions -------------------------------------------------------

/** What the model returns before the app checks it. Item numbers are `Item.n`. */
export interface DraftInstructions {
  instructions: { title: string; change: string; where: string; items: number[] }[];
  evalCases: {
    item: number;
    intent: string;
    must: string[];
    mustNot: string[];
    forbiddenStrings: string[];
  }[];
}

/** What the app removed from a model's draft because it could not be verified. */
export interface DraftCheck {
  /** Citations of items that are not bad items of this review. */
  droppedCitations: number;
  /** Instructions left with no valid citation. */
  droppedInstructions: number;
  /** Forbidden strings that are not exact text of the cited item's response. */
  droppedForbidden: number;
  /** Eval cases for items that are not bad items of this review. */
  droppedCases: number;
}
