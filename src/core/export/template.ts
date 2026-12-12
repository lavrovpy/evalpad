// The keyless export: instructions and eval cases assembled from the reviewer's own words,
// with no model. Nothing here invents a fix; where the reviewer wrote none, it says so.

import type {
  EvalCase,
  Evidence,
  EvidenceComment,
  EvidenceItem,
  Instruction,
} from "../../contracts/export";

const UNTAGGED_TITLE = "Untagged failures";
const MAX_QUOTED = 3;

export function templateInstructions(evidence: Evidence): Instruction[] {
  const byNumber = new Map(evidence.bad.map((b) => [b.n, b]));
  const itemsOf = (numbers: number[]) =>
    numbers.flatMap((n) => {
      const item = byNumber.get(n);
      return item ? [item] : [];
    });
  const where = locationOf(evidence);

  const instructions: Instruction[] = evidence.patterns.map((pattern) => ({
    title: pattern.tag,
    change:
      pattern.fix ??
      askedFor(itemsOf(pattern.items)) ??
      `The reviewer tagged these items ${quoted(pattern.tag)} and wrote no fix. Read their evidence before changing anything.`,
    where,
    items: [...pattern.items],
    origin: "reviewer",
  }));

  if (evidence.untagged.length > 0) {
    instructions.push({
      title: UNTAGGED_TITLE,
      change:
        askedFor(itemsOf(evidence.untagged)) ??
        "The reviewer marked these items bad without a tag and wrote no fix. Read their evidence before changing anything.",
      where,
      items: [...evidence.untagged],
      origin: "reviewer",
    });
  }
  return instructions;
}

export function templateEvalCases(evidence: Evidence): EvalCase[] {
  return evidence.bad.map((item) => {
    const suggestions = distinct(item.comments.map((c) => c.suggestion?.trim() ?? ""));
    return {
      id: caseId(item.n),
      fromItem: item.n,
      tags: [...item.tags],
      input: item.prompt,
      ...(item.system !== undefined ? { system: item.system } : {}),
      intent: templateIntent(item, evidence),
      must: suggestions.map((s) => `Says something to the effect of ${asExample(s)}.`),
      mustNot: distinct(item.comments.map(mustNotLine)),
      forbiddenStrings: distinct(
        item.comments
          .filter((c) => c.forbid && c.field === "response" && !c.orphaned)
          .map((c) => c.quote),
      ),
      origin: "reviewer",
    };
  });
}

/** Where the change goes: the reviewer's own description, or a plain statement that there is none. */
export function locationOf(evidence: Evidence): string {
  return (
    evidence.target ??
    "The reviewer did not say where this lives. Find the prompt or code that produced these answers."
  );
}

export function caseId(n: number): string {
  return `case-${String(n).padStart(3, "0")}`;
}

/** What a judge should look for, from the most specific thing the reviewer wrote about the item. */
export function templateIntent(item: EvidenceItem, evidence: Evidence): string {
  if (item.note) return item.note;

  const suggestion = item.comments.find((c) => c.suggestion?.trim())?.suggestion?.trim();
  if (suggestion) return `A good answer says something to the effect of ${asExample(suggestion)}.`;

  const fix = item.tags
    .map((name) => evidence.patterns.find((p) => p.tag === name)?.fix)
    .find((f) => f !== undefined);
  if (fix) return fix;

  if (item.tags.length > 0) {
    const noun = item.tags.length === 1 ? "failure" : "failures";
    return `A good answer avoids the ${noun} the reviewer tagged here: ${listOf(item.tags.map(quoted))}.`;
  }
  if (item.comments.some((c) => c.body.trim())) {
    return "A good answer avoids what the reviewer said is wrong in this response.";
  }
  return "The reviewer marked this answer as bad without saying why, so read the original response before using this case.";
}

/**
 * A suggestion is one acceptable wording, not the expected output: a judge that reads a
 * bare phrase treats it as the only answer that passes.
 */
function asExample(suggestion: string): string {
  return `${quoted(suggestion)} (an example of acceptable wording, not the only one)`;
}

/**
 * A comment body says what is wrong, often as the correction ("The window is 30 days.").
 * Listed bare under "must not", a judge would fail the answer that gets it right, so the
 * line names the passage and quotes the body as the reviewer's words.
 */
function mustNotLine(comment: EvidenceComment): string {
  const body = comment.body.trim();
  if (!body) return "";
  return comment.field === "response"
    ? `Repeat the problem the reviewer found in the passage ${quoted(comment.quote)}: ${quoted(body)}`
    : `Miss what the reviewer pointed out about ${quoted(comment.quote)} in the prompt: ${quoted(body)}`;
}

function askedFor(items: EvidenceItem[]): string | undefined {
  const words = distinct(
    items.flatMap((item) => [
      ...item.comments.map((c) => c.suggestion?.trim() ?? ""),
      item.note ?? "",
    ]),
  ).slice(0, MAX_QUOTED);
  if (words.length === 0) return undefined;
  return `Make the answers do what the reviewer asked for on these items: ${listOf(words.map(quoted))}`;
}

function quoted(text: string): string {
  return `“${text}”`;
}

function listOf(parts: string[]): string {
  if (parts.length <= 1) return parts.join("");
  return `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;
}

function distinct(values: string[]): string[] {
  return [...new Set(values.filter((v) => v !== ""))];
}
