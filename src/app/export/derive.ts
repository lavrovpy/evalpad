// What the export screen derives from a session beyond the core's Evidence: the tag ids
// behind each failure pattern (the editable fixes need them), the stat tiles, and which
// instructions the preview uses.

import type { EvalCase, Evidence, Instruction, ModelInstructions } from "../../contracts/export";
import type { DraftCheck } from "../../contracts/llm";
import type { Session } from "../../contracts/session";
import { recheckInstructions, savedCasesForExport } from "../../core/export/modelInstructions";
import { templateEvalCases, templateInstructions } from "../../core/export/template";

export interface FailureRow {
  tagId: string;
  name: string;
  count: number;
  items: number[];
  /** The stored fix, "" when there is none. */
  fix: string;
}

/**
 * One row per failure pattern, in the evidence's order. Patterns carry tag names only, so
 * each is matched back to the tag with that name and the same items.
 */
export function failureRows(session: Session, evidence: Evidence): FailureRow[] {
  const { tags, reviews } = session.state;
  const candidates = tags.map((tag) => ({
    tag,
    items: evidence.bad.filter((b) => reviews[b.id]?.tags.includes(tag.id)).map((b) => b.n),
  }));
  const used = new Set<string>();
  const rows: FailureRow[] = [];
  for (const pattern of evidence.patterns) {
    const match = candidates.find(
      (c) => !used.has(c.tag.id) && c.tag.name === pattern.tag && sameNumbers(c.items, pattern.items),
    );
    if (!match) continue;
    used.add(match.tag.id);
    rows.push({
      tagId: match.tag.id,
      name: match.tag.name,
      count: pattern.count,
      items: pattern.items,
      fix: match.tag.fix ?? "",
    });
  }
  return rows;
}

export interface ExportStats {
  reviewed: number;
  total: number;
  bad: number;
  patterns: number;
  /** Every comment on every item, parked ones included. */
  comments: number;
}

export function exportStats(session: Session, evidence: Evidence): ExportStats {
  const comments = Object.values(session.state.reviews).reduce((sum, r) => sum + r.comments.length, 0);
  return {
    reviewed: evidence.counts.reviewed,
    total: evidence.counts.total,
    bad: evidence.counts.bad,
    patterns: evidence.patterns.length,
    comments,
  };
}

export type InstructionSource = "reviewer" | "model";

/** A source the visitor picked, and the evidence it was picked against. */
export interface SourceChoice {
  source: InstructionSource;
  atHash: string;
}

/**
 * The model's instructions are the default while they match the evidence. Once the evidence
 * changes, the preview falls back to the reviewer's words; a choice the visitor makes holds
 * until the evidence changes again.
 */
export function pickSource(input: {
  model: ModelInstructions | undefined;
  currentHash: string;
  /** The current evidence hashed by the rule the model's instructions were saved with. */
  modelRuleHash?: string;
  choice: SourceChoice | null;
}): { source: InstructionSource; stale: boolean } {
  const { model, currentHash, choice } = input;
  if (!model) return { source: "reviewer", stale: false };
  const stale = model.evidenceHash !== (input.modelRuleHash ?? currentHash);
  if (choice && choice.atHash === currentHash) return { source: choice.source, stale };
  return { source: stale ? "reviewer" : "model", stale };
}

export interface ExportContent {
  instructions: Instruction[];
  evalCases: EvalCase[];
  /** Who wrote the instructions and what the check removed; `recheck` when the labels changed since. */
  written?: { model: string; check: DraftCheck; recheck?: DraftCheck };
}

/** The instructions and eval cases both exports carry, from the source the preview uses. */
export function exportContent(input: {
  evidence: Evidence;
  model: ModelInstructions | undefined;
  source: InstructionSource;
  stale: boolean;
}): ExportContent {
  const { evidence, model, source, stale } = input;
  if (source !== "model" || !model) {
    return { instructions: templateInstructions(evidence), evalCases: templateEvalCases(evidence) };
  }
  if (!stale) {
    return {
      instructions: model.instructions,
      evalCases: savedCasesForExport(model.evalCases, evidence),
      written: { model: model.model, check: model.check },
    };
  }
  const again = recheckInstructions(model, evidence);
  return {
    instructions: again.instructions,
    evalCases: again.evalCases,
    written: { model: model.model, check: model.check, recheck: again.check },
  };
}

function sameNumbers(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((n, i) => n === b[i]);
}
