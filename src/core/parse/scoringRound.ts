// An evalpad scoring round (contracts/scoring). Each item's sentence becomes the item's
// response and its context the prompt, so the review screen's comment flow works on the
// sentence unchanged. Only `id`, `text` and `context` of an item are read; every other field
// is dropped here, so nothing downstream can show the guess a sentence tests.

import type { ItemDraft, ParseResult, ParseWarning, Parser } from "../../contracts/items";
import { DEFAULT_SCALE, SCORES_KIND, SCORING_KIND, type ScoreScale, type ScoringRound } from "../../contracts/scoring";
import { isRecord, str } from "./shared";

const LABEL = "evalpad scoring round (JSON)";

function detect(text: string): number {
  if (!text.replace(/^\uFEFF/, "").trimStart().startsWith("{")) return 0;
  // A round is small; the kind may sit after the items when another tool orders keys differently.
  return text.includes(`"${SCORING_KIND}"`) || text.includes(`"${SCORES_KIND}"`) ? 1 : 0;
}

function parse(text: string): ParseResult {
  const refuse = (message: string): ParseResult => ({
    format: "scoring-round",
    conversations: [],
    items: [],
    warnings: [{ code: "bad-record", message }],
  });

  let data: unknown;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    return refuse("This scoring round is not valid JSON.");
  }
  if (!isRecord(data)) return refuse("A scoring round is one JSON object.");
  if (data.kind === SCORES_KIND) {
    return refuse("This file holds scores evalpad exported. Import the round they score instead.");
  }
  if (data.kind !== SCORING_KIND) return refuse(`A scoring round has "kind": "${SCORING_KIND}".`);

  const round = str(data.round)?.trim();
  if (!round) return refuse("This scoring round has no \"round\" name, which its scores must cite.");

  const scale = readScale(data.scale);
  if (!scale) {
    return refuse("This scoring round's scale must run between whole numbers from 1 to 9, with min below max.");
  }
  if (!Array.isArray(data.items)) return refuse("This scoring round has no \"items\" list.");

  const items: ItemDraft[] = [];
  const seen = new Set<string>();
  let bad = 0;
  let repeated = 0;
  for (const entry of data.items) {
    const id = isRecord(entry) ? str(entry.id) : undefined;
    const sentence = isRecord(entry) ? str(entry.text) : undefined;
    if (!isRecord(entry) || id === undefined || sentence === undefined || sentence.trim() === "") {
      bad++;
      continue;
    }
    if (seen.has(id)) {
      repeated++;
      continue;
    }
    seen.add(id);
    const context = str(entry.context);
    items.push({ prompt: context?.trim() ? context : "", response: sentence, sourceId: id });
  }

  const warnings: ParseWarning[] = [];
  if (bad > 0) {
    warnings.push({
      code: "bad-record",
      count: bad,
      message:
        bad === 1
          ? "1 item had no id or no text and was skipped."
          : `${String(bad)} items had no id or no text and were skipped.`,
    });
  }
  if (repeated > 0) {
    warnings.push({
      code: "bad-record",
      count: repeated,
      message:
        repeated === 1
          ? "1 item repeated an earlier item's id and was skipped."
          : `${String(repeated)} items repeated an earlier item's id and were skipped.`,
    });
  }

  const instructions = str(data.instructions)?.trim();
  const scoring: ScoringRound = { round, scale, ...(instructions ? { instructions } : {}) };
  return { format: "scoring-round", conversations: [], items, warnings, scoring };
}

/** A missing scale is the 1 to 4 one. Labels outside the scale, or not text, are dropped. */
function readScale(value: unknown): ScoreScale | null {
  if (value === undefined) return { ...DEFAULT_SCALE, labels: {} };
  if (!isRecord(value)) return null;
  const min = value.min ?? DEFAULT_SCALE.min;
  const max = value.max ?? DEFAULT_SCALE.max;
  const digit = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 9;
  if (!digit(min) || !digit(max) || min >= max) return null;

  const labels: Record<string, string> = {};
  if (isRecord(value.labels)) {
    for (let score = min; score <= max; score++) {
      const label = str(value.labels[String(score)])?.trim();
      if (label) labels[String(score)] = label;
    }
  }
  return { min, max, labels };
}

export const scoringRoundParser: Parser = { format: "scoring-round", label: LABEL, detect, parse };
