// The check behind model-assisted parsing. A model says where each prompt and response is
// (line ranges plus short verbatim anchors); this slices the text out of the input itself and
// refuses any mark it cannot verify exactly, so a model can never put words in the evidence.

import type {
  MarkedItem,
  MarkRefusal,
  MarkRefusalReason,
  ResolvedItem,
  SpanMark,
} from "../../contracts/llm";

export interface ResolveOptions {
  /** The lines the model was shown. A mark outside them points at text it never saw. */
  lines?: { first: number; last: number };
  /** No item may start before this offset: the end of the last item accepted earlier. */
  after?: number;
  /** The position of `marks[0]` in the whole reply, when these marks continue an earlier one. */
  firstIndex?: number;
  /** The first accepted item starts a chat whatever the model says: text before it was skipped. */
  startsChat?: boolean;
}

type Field = "prompt" | "response";
type Span = { start: number; end: number };
/** `detail` is the middle of the refusal sentence, and it starts with "the model". */
type Failure = { reason: MarkRefusalReason; detail: string };
type Outcome = ResolvedItem | { field: Field; failure: Failure };

/**
 * Where each line starts and where its text ends: before "\n", and before a "\r" ahead of it.
 * The listing a model reads is numbered from this too, so its line numbers mean these lines.
 */
export interface LineIndex {
  starts: number[];
  ends: number[];
}

export function indexLines(input: string): LineIndex {
  const starts: number[] = [];
  const ends: number[] = [];
  let start = 0;
  for (;;) {
    const newline = input.indexOf("\n", start);
    const stop = newline === -1 ? input.length : newline;
    starts.push(start);
    ends.push(stop > start && input[stop - 1] === "\r" ? stop - 1 : stop);
    if (newline === -1) return { starts, ends };
    start = newline + 1;
  }
}

const isSpace = (char: string | undefined) => char !== undefined && /\s/.test(char);

const lineWords = (first: number, last: number) =>
  first === last ? `line ${first}` : `lines ${first} to ${last}`;

function checkLines(mark: SpanMark, field: Field, count: number, shown?: ResolveOptions["lines"]) {
  const { startLine: first, endLine: last } = mark;
  const fail = (detail: string): Failure => ({ reason: "bad-lines", detail });
  if (!Number.isInteger(first) || !Number.isInteger(last)) {
    return fail(`the model gave line numbers for the ${field} that are not whole numbers`);
  }
  if (first < 1 || last > count) {
    return fail(
      `the model gave ${lineWords(first, last)} for the ${field}, but your text has lines 1 to ${count}`,
    );
  }
  if (last < first) {
    return fail(`the model gave a ${field} that ends on line ${last}, before it starts on line ${first}`);
  }
  if (shown && (first < shown.first || last > shown.last)) {
    return fail(
      `the model gave ${lineWords(first, last)} for the ${field}, but it was shown only ${lineWords(shown.first, shown.last)}`,
    );
  }
  return undefined;
}

/** Where `anchor` occurs once in `text`; null when it is not there, "twice" when it is there more than once. */
function onlyAt(text: string, anchor: string): number | null | "twice" {
  const at = text.indexOf(anchor);
  if (at === -1) return null;
  // A second match starting inside the first still makes the passage ambiguous ("haha" in "hahaha").
  return text.indexOf(anchor, at + 1) === -1 ? at : "twice";
}

function locate(
  input: string,
  index: LineIndex,
  mark: SpanMark,
  field: Field,
  shown?: ResolveOptions["lines"],
): Span | Failure {
  const badLines = checkLines(mark, field, index.starts.length, shown);
  if (badLines) return badLines;
  const { startLine, endLine, startsWith, endsWith } = mark;

  const firstStart = index.starts[startLine - 1] ?? 0;
  const firstEnd = index.ends[startLine - 1] ?? input.length;
  const lastStart = index.starts[endLine - 1] ?? 0;
  let start = firstStart;
  let end = index.ends[endLine - 1] ?? input.length;

  // Exact substring search on purpose: an anchor the model corrected, re-quoted or reworded
  // must fail here, because that is how a rewrite of the evidence is caught. An anchor that
  // occurs twice fails too: taking the first or the last would be a guess at the boundary.
  if (startsWith) {
    const at = onlyAt(input.slice(firstStart, firstEnd), startsWith);
    if (at === null) {
      return {
        reason: "anchor-not-found",
        detail: `the model's opening words for the ${field} are not in line ${startLine} of your text`,
      };
    }
    if (at === "twice") {
      return {
        reason: "anchor-ambiguous",
        detail: `the model's opening words for the ${field} occur more than once in line ${startLine}`,
      };
    }
    start = firstStart + at;
  }
  if (endsWith) {
    const at = onlyAt(input.slice(lastStart, end), endsWith);
    if (at === null) {
      return {
        reason: "anchor-not-found",
        detail: `the model's closing words for the ${field} are not in line ${endLine} of your text`,
      };
    }
    if (at === "twice") {
      return {
        reason: "anchor-ambiguous",
        detail: `the model's closing words for the ${field} occur more than once in line ${endLine}`,
      };
    }
    end = lastStart + at + endsWith.length;
  }
  if (start > end) {
    return {
      reason: "bad-lines",
      detail: `the model's opening words for the ${field} come after its closing words in ${lineWords(startLine, endLine)}`,
    };
  }

  while (start < end && isSpace(input[start])) start++;
  while (end > start && isSpace(input[end - 1])) end--;
  if (start === end) {
    return {
      reason: "empty",
      detail: `the model marked a ${field} in ${lineWords(startLine, endLine)} that holds no text`,
    };
  }
  return { start, end };
}

function resolveItem(
  input: string,
  index: LineIndex,
  mark: MarkedItem,
  after: number,
  shown?: ResolveOptions["lines"],
): Outcome {
  const prompt = locate(input, index, mark.prompt, "prompt", shown);
  if ("reason" in prompt) return { field: "prompt", failure: prompt };
  if (prompt.start < after) {
    const detail = "the model marked a prompt that starts inside the item before it";
    return { field: "prompt", failure: { reason: "out-of-order", detail } };
  }
  const response = locate(input, index, mark.response, "response", shown);
  if ("reason" in response) return { field: "response", failure: response };
  if (response.start < prompt.end) {
    const detail = "the model marked the response before the end of its prompt";
    return { field: "response", failure: { reason: "out-of-order", detail } };
  }
  return {
    prompt: input.slice(prompt.start, prompt.end),
    response: input.slice(response.start, response.end),
    newChat: mark.newChat === true,
    promptSpan: prompt,
    responseSpan: response,
  };
}

/**
 * Resolves marks in order. A mark that fails any check is refused whole, with the field that
 * failed first; the others are still resolved. Each accepted item starts after the one before.
 */
export function resolveMarks(
  input: string,
  marks: MarkedItem[],
  options: ResolveOptions = {},
): { items: ResolvedItem[]; refusals: MarkRefusal[] } {
  const index = indexLines(input);
  const firstIndex = options.firstIndex ?? 0;
  const items: ResolvedItem[] = [];
  const refusals: MarkRefusal[] = [];
  let after = options.after ?? 0;
  // A refused item that opened a chat still opens it: the next accepted item must not join
  // the chat before the refused one.
  let opensChat = options.startsChat === true;

  marks.forEach((mark, i) => {
    const outcome = resolveItem(input, index, mark, after, options.lines);
    if ("failure" in outcome) {
      // Only a mark the text refused passes its boundary on. One refused for its lines or its
      // order is a repeat of an item accepted before, or a mark outside the window.
      const textRefused = ["anchor-not-found", "anchor-ambiguous", "empty"].includes(outcome.failure.reason);
      if (mark.newChat === true && textRefused) opensChat = true;
      const n = firstIndex + i;
      refusals.push({
        index: n,
        field: outcome.field,
        reason: outcome.failure.reason,
        message: `Item ${n + 1}: ${outcome.failure.detail}, so the item was left out.`,
      });
      return;
    }
    items.push(opensChat ? { ...outcome, newChat: true } : outcome);
    opensChat = false;
    after = outcome.responseSpan.end;
  });

  return { items, refusals };
}
