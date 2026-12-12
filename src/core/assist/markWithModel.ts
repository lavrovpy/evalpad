// Model-assisted parsing for a paste in no known format. The model reads a numbered listing
// and returns only positions; resolveMarks slices the text out of the paste and refuses what
// it cannot verify. Long pastes are read in windows of lines, one model call per window.

import type { ItemDraft, ParseResult, ParseWarning } from "../../contracts/items";
import {
  type JsonSchema,
  type LlmClient,
  LlmError,
  type MarkedItem,
  type MarkRefusal,
  type ResolvedItem,
  type SpanMark,
} from "../../contracts/llm";
import { indexLines, type LineIndex, resolveMarks } from "./resolveMarks";

const WINDOW_LINES = 400;
const MAX_WINDOW_LINES = 3200;
const MAX_CALLS = 40;
/** A line longer than this is shown as its head, a count of the hidden middle, and its tail. */
const LONG_LINE = 240;
const HEAD = 160;
const TAIL = 60;
const CONVERSATION_ID = "paste";

const SYSTEM_PROMPT = `You find the exchanges in a chat history that a user pasted into a review tool. The text was copied from a chat app, a web page, an export or a terminal, so its layout is unknown: speakers may be labelled in any way or not at all, and interface text may sit between the turns.

Find every prompt the user wrote and the assistant response that answers it, in the order they appear. One prompt with its response is one item.

The text is shown as a listing. Each line starts with its line number, a bar and a space ("12| "); these are not part of the text. You give positions, never the text itself. The app slices each prompt and response out of the pasted text by your positions, shows the reviewer that exact text, and refuses any position it cannot verify, because the reviewer must read what was really said.

For the prompt and the response of each item:
- start_line and end_line: the first and the last line it is on, by the numbers in the listing. The range covers those lines whole unless an anchor narrows it.
- starts_with: only when it begins after other text on its first line, such as a speaker label or a timestamp ("User: Is it…", "[09:14] Can you…"). Give its first few words, enough to be unique on that line. Otherwise "".
- ends_with: only when other text follows it on its last line, such as "Copy code" or a timestamp. Give its last few words. Otherwise "".

The app compares anchors with the line character for character. Copy them exactly as the listing shows them: keep typos, capitals, punctuation, quote marks, spacing and emoji as they are, and never correct, straighten, translate or paraphrase them. Take them only from text you can see: a very long line is shown shortened, with a marker such as ⟪+1200 chars⟫ in place of its hidden middle, and an anchor must not include the marker or text from the hidden part. An anchor that does not match exactly drops the item.

Rules:
- Keep speaker labels, names, timestamps, separators and interface text ("Copy code", "Edit", "Regenerate", "Share", "Thinking…", "2 / 2", rating buttons) out of the ranges: start and end each range on the user's or the assistant's own words, and use an anchor when such text shares a line with them. Interface text between two paragraphs of one turn stays inside that turn's range.
- When the user wrote several messages in a row before one answer, the prompt runs from the first of them to the last. When the assistant answered in several messages in a row, the response runs from the first to the last.
- Do not merge two exchanges into one item, and do not split one response into two items.
- Leave out a prompt with no response after it, and a response whose prompt is not in the listing: the listing may begin in the middle of an exchange that was already read.
- When the listing stops before the text does, the last exchange may go on past the last line: mark what you can see, up to the last line.
- Items follow the order of the text and never overlap.
- When nothing in the listing is an exchange between a user and an assistant, return an empty list: {"items": []}.`;

const SPAN_SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    start_line: { type: "integer" },
    end_line: { type: "integer" },
    starts_with: { type: "string" },
    ends_with: { type: "string" },
  },
  required: ["start_line", "end_line", "starts_with", "ends_with"],
  additionalProperties: false,
};

const SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: { prompt: SPAN_SCHEMA, response: SPAN_SCHEMA },
        required: ["prompt", "response"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
};

// --- The listing ---------------------------------------------------------------------------

const lineText = (input: string, index: LineIndex, line: number) =>
  input.slice(index.starts[line - 1], index.ends[line - 1]);

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff;

function shortened(line: string): string {
  if (line.length <= LONG_LINE) return line;
  // A cut never splits a surrogate pair: half an emoji is not valid text, and a provider may
  // refuse a request that carries one.
  const head = isHighSurrogate(line.charCodeAt(HEAD - 1)) ? HEAD - 1 : HEAD;
  let tail = line.length - TAIL;
  if (isLowSurrogate(line.charCodeAt(tail))) tail += 1;
  return `${line.slice(0, head)} ⟪+${tail - head} chars⟫ ${line.slice(tail)}`;
}

function listing(input: string, index: LineIndex, first: number, last: number, total: number): string {
  const header =
    last < total
      ? `Lines ${first} to ${last} of ${total}. The text continues after line ${last}, so the last exchange here may be cut off.`
      : `Lines ${first} to ${last} of ${total}. The text ends here.`;
  const lines = [header, ""];
  for (let n = first; n <= last; n++) lines.push(`${n}| ${shortened(lineText(input, index, n))}`);
  return lines.join("\n");
}

// --- The reply -----------------------------------------------------------------------------

const badOutput = () =>
  new LlmError("bad-output", "The model's reply was not the list of line ranges that was asked for.");

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function toAnchor(value: unknown): string | undefined {
  // The schema asks for "" when there is no anchor; a provider that does not enforce it may
  // leave the field out or send null, which means the same.
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string") throw badOutput();
  return value;
}

function toSpan(value: unknown): SpanMark {
  if (!isRecord(value)) throw badOutput();
  const startLine = value["start_line"];
  const endLine = value["end_line"];
  // Any number passes here: a fraction or a line outside the text is resolveMarks' to refuse,
  // for that item alone.
  if (typeof startLine !== "number" || typeof endLine !== "number") throw badOutput();
  return {
    startLine,
    endLine,
    startsWith: toAnchor(value["starts_with"]),
    endsWith: toAnchor(value["ends_with"]),
  };
}

function toMarks(value: unknown): MarkedItem[] {
  if (!isRecord(value) || !Array.isArray(value["items"])) throw badOutput();
  return value["items"].map((item: unknown) => {
    if (!isRecord(item)) throw badOutput();
    return { prompt: toSpan(item["prompt"]), response: toSpan(item["response"]) };
  });
}

// --- Windows -------------------------------------------------------------------------------

/** The 1-based line that holds `offset`. */
function lineAt(index: LineIndex, offset: number): number {
  let low = 0;
  let high = index.starts.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((index.starts[mid] ?? 0) <= offset) low = mid;
    else high = mid - 1;
  }
  return low + 1;
}

/** The line of the first text at or after `offset`, or one past the last line when none is left. */
function firstTextLineFrom(input: string, index: LineIndex, offset: number): number {
  const text = /\S/g;
  text.lastIndex = offset;
  const found = text.exec(input);
  return found ? lineAt(index, found.index) : index.starts.length + 1;
}

/** The last line from `first` to `last` that is not blank, or `first - 1` when all are. */
function lastTextLine(input: string, index: LineIndex, first: number, last: number): number {
  for (let n = last; n >= first; n--) if (/\S/.test(lineText(input, index, n))) return n;
  return first - 1;
}

interface Step {
  /** The window's items that are final. */
  keep: ResolvedItem[];
  /** The first line of the next window. */
  next: number;
  size: number;
  /** An exchange longer than the largest window was kept as it was marked. */
  long?: boolean;
  /** The largest window held no exchange, and reading moves on past it. */
  empty?: boolean;
}

/**
 * Decides what a window's items settle and where the next window starts. The next window
 * starts at the first text after the last item kept, not at the line after the window: a
 * prompt whose answer lay past the window was left out by the model, and is read again there.
 */
function nextStep(
  input: string,
  index: LineIndex,
  window: { start: number; end: number; size: number; total: number },
  items: ResolvedItem[],
): Step {
  const { start, end, size, total } = window;
  const last = items.at(-1);
  if (end === total) return { keep: items, next: total + 1, size: WINDOW_LINES };
  if (!last) {
    // A prompt longer than the window shows no response, so the model leaves it out: the same
    // lines are read again in a larger window before reading moves on.
    if (size < MAX_WINDOW_LINES) return { keep: [], next: start, size: size * 2 };
    return { keep: [], next: end + 1, size: WINDOW_LINES, empty: true };
  }

  const after = (item: ResolvedItem) =>
    Math.max(firstTextLineFrom(input, index, item.responseSpan.end), start + 1);

  // Blank lines at the end of the window do not count: a response that ends just before them
  // may go on after them.
  const reachesEnd =
    lineAt(index, last.responseSpan.end - 1) >= lastTextLine(input, index, start, end) - 1;
  if (!reachesEnd) return { keep: items, next: after(last), size: WINDOW_LINES };

  const promptLine = lineAt(index, last.promptSpan.start);
  if (promptLine > start) return { keep: items.slice(0, -1), next: promptLine, size: WINDOW_LINES };
  if (size < MAX_WINDOW_LINES) return { keep: [], next: start, size: size * 2 };
  return { keep: items, next: after(last), size: WINDOW_LINES, long: true };
}

const plural = (count: number, one: string, many: string) => (count === 1 ? one : many);

function warningsFor(
  refused: number,
  long: number,
  gaps: [number, number][],
  stoppedAt: number | undefined,
  total: number,
) {
  const warnings: ParseWarning[] = [];
  if (refused > 0) {
    warnings.push({
      code: "refused-mark",
      count: refused,
      message: `The model's marks did not match your text for ${refused} ${plural(refused, "item, so it was", "items, so they were")} left out.`,
    });
  }
  if (long > 0) {
    warnings.push({
      code: "truncated",
      count: long,
      message: `${plural(long, "One exchange is", `${long} exchanges are`)} longer than the ${MAX_WINDOW_LINES} lines the model reads at once, so ${plural(long, "its response", "their responses")} may end early.`,
    });
  }
  if (gaps.length > 0) {
    const ranges = gaps.map(([first, last]) => `${first} to ${last}`);
    const listed = ranges.length === 1 ? ranges.join("") : `${ranges.slice(0, -1).join(", ")} and ${ranges.at(-1) ?? ""}`;
    warnings.push({
      code: "truncated",
      message: `The model found no exchange in lines ${listed} of ${total}. It reads at most ${MAX_WINDOW_LINES} lines at once, so a prompt longer than that, and its answer, may be missing.`,
    });
  }
  if (stoppedAt !== undefined) {
    warnings.push({
      code: "truncated",
      message: `The model read lines 1 to ${stoppedAt} of ${total} and stopped there: one paste gets at most ${MAX_CALLS} model calls, so the rest was left out.`,
    });
  }
  return warnings;
}

export async function markWithModel(
  input: string,
  client: LlmClient,
  opts: { signal?: AbortSignal; onProgress?: (p: { line: number; lines: number }) => void } = {},
): Promise<{ result: ParseResult; refusals: MarkRefusal[]; calls: number }> {
  const index = indexLines(input);
  const total = lastTextLine(input, index, 1, index.starts.length);
  const accepted: ResolvedItem[] = [];
  const refusals: MarkRefusal[] = [];
  let calls = 0;
  let marksSeen = 0;
  let long = 0;
  /** Lines where the largest window found no exchange, merged where they touch. */
  const gaps: [number, number][] = [];
  let stoppedAt: number | undefined;
  let start = 1;
  let size = WINDOW_LINES;

  while (start <= total) {
    if (calls === MAX_CALLS) {
      stoppedAt = start - 1;
      break;
    }
    const end = Math.min(start + size - 1, total);
    const reply = await client.json({
      system: SYSTEM_PROMPT,
      user: listing(input, index, start, end, total),
      schema: SCHEMA,
      schemaName: "marked_items",
      effort: "low",
      signal: opts.signal,
    });
    calls++;

    const marks = toMarks(reply.value);
    const resolved = resolveMarks(input, marks, {
      lines: { first: start, last: end },
      after: accepted.at(-1)?.responseSpan.end ?? 0,
      firstIndex: marksSeen,
    });
    const step = nextStep(input, index, { start, end, size, total }, resolved.items);

    // A refused mark inside the part the next window reads again would be counted twice.
    const isReadAgain = (refusal: MarkRefusal) => {
      const line = marks[refusal.index - marksSeen]?.prompt.startLine ?? 0;
      return step.next <= end && line >= step.next && line <= end;
    };
    refusals.push(...resolved.refusals.filter((r) => !isReadAgain(r)));
    accepted.push(...step.keep);
    if (step.long) long++;
    // The last window finding nothing right after a gap is the rest of the same gap.
    const gap = gaps.at(-1);
    const extendsGap = gap !== undefined && gap[1] === start - 1;
    if (step.empty || (extendsGap && end === total && step.keep.length === 0)) {
      if (gap !== undefined && extendsGap) gap[1] = end;
      else gaps.push([start, end]);
    }

    marksSeen += marks.length;
    start = step.next;
    size = step.size;
    opts.onProgress?.({ line: end, lines: total });
  }

  const items: ItemDraft[] = accepted.map((item, turn) => ({
    prompt: item.prompt,
    response: item.response,
    conversationId: CONVERSATION_ID,
    turn,
  }));
  return {
    result: {
      format: "model-marked",
      conversations: [{ id: CONVERSATION_ID }],
      items,
      warnings: warningsFor(refusals.length, long, gaps, stoppedAt, total),
    },
    refusals,
    calls,
  };
}
