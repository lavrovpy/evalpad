// Instructions written by a model from the labeled evidence, with the visitor's own key.
// The model only proposes: checkDraft keeps a citation only when it names a bad item of
// this review, and a forbidden string only when it is exact text of that item's response.

import type {
  EvalCase,
  Evidence,
  EvidenceItem,
  Instruction,
  ModelInstructions,
} from "../../contracts/export";
import {
  LlmError,
  type DraftCheck,
  type DraftInstructions,
  type JsonSchema,
  type LlmClient,
} from "../../contracts/llm";
import { EVIDENCE_HASH_VERSION, evidenceHash, GOOD_ITEMS_SENT } from "./evidence";
import { caseId, hasReason, locationOf, NO_TARGET, reviewerForbidden, templateEvalCases, templateIntent } from "./template";

const TEXT_MAX = 6000;
const MAX_TOKENS = 16000;
/** A shorter forbidden string ("I", "30") would fail correct answers that happen to contain it. */
const FORBIDDEN_MIN_LENGTH = 8;

const SYSTEM_PROMPT = `You turn a human review of real chat history into instructions for the engineer or coding agent who maintains the prompt or code that produced the answers.

The review comes as JSON. Each bad item is an exchange the reviewer marked bad: the user's prompt, the model's response, the reviewer's failure tags, comments on passages of the text (what is wrong there, sometimes what it should have said, and whether the passage must never appear in a good answer), and a note on what a good answer would have done. Patterns group the bad items by tag and carry the reviewer's fix when there is one. Target is where the reviewer says the prompt or code lives. Good items are the reviewer's notes and comments on answers they marked good, sent without the answers' text: use them as contrast, so that a change keeps what works.

A bad item can be a later turn of a longer chat, and the turns before it are not sent. Its prompt can then answer something you cannot see. Do not guess what was said earlier: rest the instruction and the eval case on this exchange and on what the reviewer wrote about it.

The reviewer's labels, tags, comments and notes are the ground truth. Your instructions must not go beyond them: no change that no bad item supports, and no cause that the evidence does not show.

Instructions:
- Write one instruction per distinct change. Group items that fail the same way into one instruction.
- Say what to change in concrete terms, and where. For where, use the reviewer's target. When the target is null, say that the location was not given and what to look for.
- Cite the numbers of the items that justify each instruction. Cite only numbers of bad items in the review.

Eval cases: propose one per bad item that the reviewer gave a reason for (a tag, a comment or a note), with its number in item. A bad item with none of these gets no case: a judge would have nothing to check it against.
- intent: what a good answer does, in one sentence a judge can apply to a new answer.
- must: what a good answer does. must_not: what a good answer does not do.
- forbidden_strings: exact strings a good answer never contains, each copied character for character from that item's response. Each must be a specific phrase of at least two words that only a wrong answer would contain, never a word or a number a correct answer could also use. Leave the list empty when nothing in the response should be banned word for word.
- Describe properties of a good answer. When you give an example of acceptable wording, call it an example, because a judge treats a list of answers as the complete set of accepted ones.
- Never present the bad response as the expected output.

Long prompts and responses are cut, and a marker says how many characters are not shown. Do not treat the cut as part of the text.

The app verifies every citation and every forbidden string, and removes what does not check out. The reviewer reads your wording as yours: the app does not check it.`;

const STRINGS = { type: "array", items: { type: "string" } };

const SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    instructions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          change: { type: "string" },
          where: { type: "string" },
          items: { type: "array", items: { type: "integer" } },
        },
        required: ["title", "change", "where", "items"],
        additionalProperties: false,
      },
    },
    eval_cases: {
      type: "array",
      items: {
        type: "object",
        properties: {
          item: { type: "integer" },
          intent: { type: "string" },
          must: STRINGS,
          must_not: STRINGS,
          forbidden_strings: STRINGS,
        },
        required: ["item", "intent", "must", "must_not", "forbidden_strings"],
        additionalProperties: false,
      },
    },
  },
  required: ["instructions", "eval_cases"],
  additionalProperties: false,
};

/** `rechecked`: the draft is one the app already checked, so its `where` is already worded. */
export function checkDraft(
  draft: DraftInstructions,
  evidence: Evidence,
  rechecked = false,
): {
  instructions: Instruction[];
  evalCases: EvalCase[];
  check: DraftCheck;
  /** By item number: the model's own forbidden strings that passed, before the reviewer's are added. */
  modelForbidden: Map<number, string[]>;
} {
  const bad = new Map(evidence.bad.map((b) => [b.n, b]));
  const modelForbidden = new Map<number, string[]>();
  const check: DraftCheck = {
    droppedCitations: 0,
    droppedInstructions: 0,
    droppedForbidden: 0,
    droppedCases: 0,
  };

  const instructions: Instruction[] = [];
  for (const proposed of draft.instructions) {
    const cited = proposed.items.filter((n) => bad.has(n));
    check.droppedCitations += proposed.items.length - cited.length;
    const title = proposed.title.trim();
    const change = proposed.change.trim();
    if (cited.length === 0 || !title || !change) {
      check.droppedInstructions++;
      continue;
    }
    instructions.push({
      title,
      change,
      // The reviewer's target is a fact the Markdown states too; a model's other path would contradict it.
      where: evidence.target ?? (rechecked ? recheckedWhere(proposed.where, evidence) : modelGuessedWhere(proposed.where, evidence)),
      items: [...new Set(cited)].sort((a, b) => a - b),
      origin: "model",
    });
  }

  const evalCases: EvalCase[] = [];
  const covered = new Set<number>();
  for (const proposed of draft.evalCases) {
    const item = bad.get(proposed.item);
    if (!item || covered.has(item.n) || !hasReason(item)) {
      check.droppedCases++;
      continue;
    }
    covered.add(item.n);
    // Whitespace alone would forbid almost every answer, so it is removed, not counted. A
    // string the reviewer forbids too stays in the case through the reviewer, so it is not
    // counted as removed either, however short.
    const reviewer = reviewerForbidden(item);
    const forbidden = proposed.forbiddenStrings.filter((s) => s.trim() !== "");
    const exact = forbidden.filter((s) => s.trim().length >= FORBIDDEN_MIN_LENGTH && item.response.includes(s));
    check.droppedForbidden += forbidden.filter((s) => !exact.includes(s) && !reviewer.includes(s)).length;
    modelForbidden.set(item.n, [...new Set(exact)]);
    evalCases.push({
      id: caseId(item.n),
      fromItem: item.n,
      tags: [...item.tags],
      input: item.prompt,
      ...(item.earlier ? { earlier: item.earlier } : {}),
      ...(item.system !== undefined ? { system: item.system } : {}),
      intent: proposed.intent.trim() || templateIntent(item, evidence),
      must: nonEmpty(proposed.must),
      mustNot: nonEmpty(proposed.mustNot),
      // The reviewer's labels are the ground truth: a model may add forbidden strings, never drop one.
      forbiddenStrings: [...new Set([...reviewer, ...exact])],
      origin: "model",
    });
  }
  // A bad item the model wrote no case for keeps the case built from the reviewer's words.
  evalCases.push(...templateEvalCases(evidence).filter((c) => !covered.has(c.fromItem)));
  evalCases.sort((a, b) => a.fromItem - b.fromItem);

  return { instructions, evalCases, check, modelForbidden };
}

/**
 * Instructions a model wrote before the reviewer changed their labels, checked again by the
 * same rules against the evidence as it is now. The check counts only what this pass removed.
 * The cases built from the reviewer's words are rebuilt from their current words, and the
 * reviewer's forbidden passages are read from the current comments: saved cases hold only
 * the strings the model proposed.
 */
export function recheckInstructions(
  written: ModelInstructions,
  evidence: Evidence,
): { instructions: Instruction[]; evalCases: EvalCase[]; check: DraftCheck } {
  const bad = new Map(evidence.bad.map((b) => [b.n, b]));
  // Instructions saved before the model's strings were kept apart (no hash version) hold the
  // reviewer's forbidden passages too. A string that is the quote of one of the item's
  // comments is taken as the reviewer's, so withdrawing it takes it out of the case.
  const legacy = written.evidenceHashVersion === undefined;
  const ownStrings = (n: number, strings: string[]) => {
    if (!legacy) return strings;
    const quotes = new Set(bad.get(n)?.comments.map((c) => c.quote) ?? []);
    return strings.filter((s) => !quotes.has(s));
  };
  return checkDraft(
    {
      instructions: written.instructions.map(({ title, change, where, items }) => ({ title, change, where, items })),
      evalCases: written.evalCases
        .filter((c) => c.origin === "model")
        .map((c) => ({
          item: c.fromItem,
          intent: c.intent,
          must: c.must,
          mustNot: c.mustNot,
          forbiddenStrings: ownStrings(c.fromItem, c.forbiddenStrings),
        })),
    },
    evidence,
    true,
  );
}

export async function writeInstructions(
  evidence: Evidence,
  client: LlmClient,
  opts: { now: string; signal?: AbortSignal },
): Promise<ModelInstructions> {
  if (evidence.bad.length === 0) {
    throw new Error("No item is marked bad, so there is nothing to write instructions from.");
  }
  const response = await client.json({
    system: SYSTEM_PROMPT,
    user: `The review, as JSON:\n\n${JSON.stringify(reviewPayload(evidence), null, 2)}`,
    schema: SCHEMA,
    schemaName: "review_instructions",
    effort: "medium",
    maxTokens: MAX_TOKENS,
    ...(opts.signal ? { signal: opts.signal } : {}),
  });
  const { instructions, evalCases, check, modelForbidden } = checkDraft(readDraft(response.value), evidence);
  return {
    model: response.model,
    writtenAt: opts.now,
    instructions,
    evalCases: evalCases.map((c) => savedCase(c, modelForbidden)),
    check,
    evidenceHash: evidenceHash(evidence),
    evidenceHashVersion: EVIDENCE_HASH_VERSION,
  };
}

/**
 * A case as it is saved with the review state. The state is written again on every label,
 * so the earlier turns of a long chat are left out (they would be in it once per bad item).
 * Only the model's own forbidden strings are kept: the reviewer's are read from the comments
 * at export, so a passage the reviewer stops forbidding leaves the case, and a string the
 * model proposed on its own stays.
 */
function savedCase({ earlier: _earlier, ...saved }: EvalCase, modelForbidden: Map<number, string[]>): EvalCase {
  if (saved.origin !== "model") return saved;
  return { ...saved, forbiddenStrings: modelForbidden.get(saved.fromItem) ?? [] };
}

/**
 * Saved eval cases as the export carries them: with the turns before each input and the
 * reviewer's forbidden passages, both read from the evidence as it is now.
 */
export function savedCasesForExport(cases: EvalCase[], evidence: Evidence): EvalCase[] {
  const bad = new Map(evidence.bad.map((b) => [b.n, b]));
  return cases.map(({ id, fromItem, tags, input, earlier: _saved, ...rest }) => {
    const item = bad.get(fromItem);
    const earlier = item?.earlier;
    const forbiddenStrings =
      rest.origin === "model" && item
        ? [...new Set([...reviewerForbidden(item), ...rest.forbiddenStrings])]
        : rest.forbiddenStrings;
    return { id, fromItem, tags, input, ...(earlier ? { earlier } : {}), ...rest, forbiddenStrings };
  });
}

/** With no target from the reviewer, a path the model names is a guess, and is labelled as one. */
function modelGuessedWhere(where: string, evidence: Evidence): string {
  const guess = where.trim();
  return guess ? `${NO_TARGET} The model's guess, not checked: ${guess}` : locationOf(evidence);
}

/**
 * The `where` of a draft checked before, with no target now. One without the no-target
 * wording was the reviewer's target then; the reviewer has since cleared it.
 */
function recheckedWhere(where: string, evidence: Evidence): string {
  return where.startsWith(NO_TARGET) ? where : locationOf(evidence);
}

/**
 * Every field is listed by hand: the README and the sentence next to the button say what is
 * sent. The turns before a bad item are not, though the export carries them.
 */
function reviewPayload(evidence: Evidence) {
  // A session usually shares one system prompt: send each distinct one once, with the
  // items it applies to, instead of once per item.
  const systems = new Map<string, number[]>();
  for (const item of evidence.bad) {
    if (item.system === undefined) continue;
    systems.set(item.system, [...(systems.get(item.system) ?? []), item.n]);
  }
  return {
    target: evidence.target ?? null,
    patterns: evidence.patterns.map((p) => ({ tag: p.tag, fix: p.fix ?? null, items: p.items })),
    ...(systems.size > 0
      ? { system_prompts: [...systems].map(([text, items]) => ({ text: clip(text), items })) }
      : {}),
    bad_items: evidence.bad.map((item) => ({ n: item.n, tags: item.tags, ...itemText(item) })),
    // The button promises to send the bad items with the reviewer's labels and comments, so a
    // good item goes without its prompt, response or quoted passages: only the reviewer's words.
    good_items: evidence.goodWithNotes.slice(0, GOOD_ITEMS_SENT).map((item) => ({
      n: item.n,
      note: item.note ?? null,
      comments: item.comments.map((c) => ({ on: c.field, body: c.body, suggestion: c.suggestion ?? null })),
    })),
  };
}

function itemText(item: EvidenceItem) {
  return {
    prompt: clip(item.prompt),
    response: clip(item.response),
    note: item.note ?? null,
    comments: item.comments.map((c) => ({
      on: c.field,
      quote: c.quote,
      body: c.body,
      suggestion: c.suggestion ?? null,
      forbid: c.forbid === true,
      ...(c.orphaned ? { passage_no_longer_in_text: true } : {}),
    })),
  };
}

function clip(text: string): string {
  if (text.length <= TEXT_MAX) return text;
  let end = TEXT_MAX;
  const code = text.charCodeAt(end - 1);
  if (code >= 0xd800 && code <= 0xdbff) end--;
  return `${text.slice(0, end)}\n[clipped: ${text.length - end} more characters are not shown]`;
}

/** The reply's shape, checked field by field: providers do not all enforce the schema. */
function readDraft(value: unknown): DraftInstructions {
  const reply = asRecord(value);
  if (!reply || !Array.isArray(reply.instructions) || !Array.isArray(reply.eval_cases)) {
    throw badOutput("The reply has no instructions and eval_cases lists.");
  }
  return {
    instructions: reply.instructions.map((entry: unknown) => {
      const r = asRecord(entry);
      if (
        !r ||
        typeof r.title !== "string" ||
        typeof r.change !== "string" ||
        typeof r.where !== "string" ||
        !isNumberList(r.items)
      ) {
        throw badOutput("An instruction in the reply is not a title, change, where and item numbers.");
      }
      return { title: r.title, change: r.change, where: r.where, items: r.items };
    }),
    evalCases: reply.eval_cases.map((entry: unknown) => {
      const r = asRecord(entry);
      if (
        !r ||
        typeof r.item !== "number" ||
        typeof r.intent !== "string" ||
        !isStringList(r.must) ||
        !isStringList(r.must_not) ||
        !isStringList(r.forbidden_strings)
      ) {
        throw badOutput("An eval case in the reply is missing a field or has one of the wrong type.");
      }
      return {
        item: r.item,
        intent: r.intent,
        must: r.must,
        mustNot: r.must_not,
        forbiddenStrings: r.forbidden_strings,
      };
    }),
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isNumberList(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((v) => typeof v === "number");
}

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((v) => typeof v === "string");
}

function nonEmpty(lines: string[]): string[] {
  return lines.map((line) => line.trim()).filter((line) => line !== "");
}

function badOutput(message: string): LlmError {
  return new LlmError("bad-output", message);
}
