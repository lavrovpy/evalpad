// The JSON export, for programs. Session facts come from the same Evidence the Markdown is
// built from, so the two exports never disagree about counts or order.

import { APP_NAME } from "../../brand";
import {
  EXPORT_VERSION,
  type EvalCase,
  type Evidence,
  type ExportBundle,
  type Instruction,
} from "../../contracts/export";
import type { Session } from "../../contracts/session";
import { evidenceComment, labelOf, noteOf, sortedComments, tagNamesOf } from "./evidence";

export function buildBundle(input: {
  session: Session;
  evidence: Evidence;
  instructions: Instruction[];
  evalCases: EvalCase[];
  exportedAt: string;
  labelsChangedAfterInstructions?: boolean;
}): ExportBundle {
  const { session, evidence } = input;
  const { tags, reviews } = session.state;
  const badReviews = evidence.bad.flatMap((b) => {
    const review = reviews[b.id];
    return review ? [review] : [];
  });
  const badCount = (tagId: string) => badReviews.filter((r) => r.tags.includes(tagId)).length;

  const items: ExportBundle["items"] = [];
  for (const item of [...session.corpus.items].sort((a, b) => a.n - b.n)) {
    const review = reviews[item.id];
    if (!review) continue;
    const verdict = labelOf(review) ?? null;
    const note = noteOf(review);
    const touched =
      verdict !== null || review.parked === true || note !== undefined || review.comments.length > 0;
    if (!touched) continue;
    items.push({
      n: item.n,
      id: item.id,
      prompt: item.prompt,
      response: item.response,
      verdict,
      parked: review.parked === true,
      tags: tagNamesOf(review, tags),
      ...(note !== undefined ? { note } : {}),
      comments: sortedComments(review).map((c) => ({
        ...evidenceComment(item, c),
        start: c.start,
        end: c.end,
      })),
      ...(item.tools && item.tools.length > 0 ? { tools: item.tools } : {}),
    });
  }

  return {
    app: APP_NAME,
    version: EXPORT_VERSION,
    exportedAt: input.exportedAt,
    session: {
      name: evidence.sessionName,
      format: evidence.format,
      counts: evidence.counts,
      order: evidence.order,
      ...(evidence.rankedBy ? { rankedBy: evidence.rankedBy } : {}),
      ...(evidence.target ? { target: evidence.target } : {}),
    },
    tags: tags.map((t) => {
      const fix = t.fix?.trim();
      return { name: t.name, ...(fix ? { fix } : {}), count: badCount(t.id) };
    }),
    items,
    instructions: input.instructions,
    evalCases: input.evalCases,
    ...(input.labelsChangedAfterInstructions ? { labelsChangedAfterInstructions: true as const } : {}),
  };
}
