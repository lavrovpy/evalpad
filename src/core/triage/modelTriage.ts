// Model triage: the visitor's own key scores how likely each exchange is a problem. Like the
// keyless signals, the result only orders the queue; the model's reasons stay hidden until
// the reviewer has answered.

import type { Item } from "../../contracts/items";
import type { JsonSchema, LlmClient, TriageProgress } from "../../contracts/llm";
import { LlmError } from "../../contracts/llm";
import type { RankEntry, Ranking } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";
import { headOf, tailOf } from "../text";
import { nextInConversation } from "./signals";

const DEFAULT_LIMIT = 300;
const BATCH_SIZE = 15;
const MAX_IN_FLIGHT = 3;
const MAX_TOKENS = 4000;
const PROMPT_MAX = 500;
const NEXT_MAX = 200;
const RESPONSE_WHOLE_MAX = 1200;
const RESPONSE_HEAD = 800;
const RESPONSE_TAIL = 400;
const REASON_MAX = 140;

/** These end the whole run: retrying the next batch would fail the same way. */
const FATAL_KINDS: ReadonlySet<string> = new Set(["auth", "network", "rate-limit", "aborted"]);

const SYSTEM_PROMPT = `You will see exchanges from real chat history: a user's prompt, the assistant's response, and often the first words of what the user said next.

For each exchange, estimate how likely a careful human reviewer would mark the response as a problem, from 0 (clearly fine) to 100 (clearly a problem).

Signs of a problem: a factual error, an instruction in the prompt that was ignored, a refusal of a reasonable request, hedging without answering, the wrong format or language, invented specifics, contradicting an earlier statement, an incomplete answer, and a user who pushes back or asks again. What the user said next is a strong sign of how the answer landed.

Most exchanges are fine. Use the whole scale and do not default to the middle.

Give a reason of at most 15 words that describes what you observed, not a verdict. Write "the response skips the second question", not "bad answer".

Return one entry for every item, using its number. Long text is shortened: a marker in a response says how many characters are hidden, so do not treat the cut as part of the answer.

Your score only orders a review queue. A human decides.`;

const SCHEMA: JsonSchema = {
  type: "object",
  properties: {
    items: {
      type: "array",
      items: {
        type: "object",
        properties: { n: { type: "integer" }, risk: { type: "integer" }, reason: { type: "string" } },
        required: ["n", "risk", "reason"],
        additionalProperties: false,
      },
    },
  },
  required: ["items"],
  additionalProperties: false,
};

function clipResponse(response: string): string {
  if (response.length <= RESPONSE_WHOLE_MAX) return response;
  const head = headOf(response, RESPONSE_HEAD);
  const tail = tailOf(response, RESPONSE_TAIL);
  return `${head}\n[... ${response.length - head.length - tail.length} characters hidden ...]\n${tail}`;
}

function describeItem(item: Item, following: Item | undefined): string {
  const lines = [
    `### Item ${item.n}`,
    "Prompt:",
    headOf(item.prompt, PROMPT_MAX),
    "Response:",
    clipResponse(item.response),
  ];
  if (following) lines.push("The user's next message:", headOf(following.prompt, NEXT_MAX));
  return lines.join("\n");
}

function readEntries(value: unknown, batch: Item[]): Map<string, RankEntry> {
  const byNumber = new Map(batch.map((item) => [item.n, item]));
  const entries = new Map<string, RankEntry>();
  const list = (value as { items?: unknown } | null)?.items;
  if (!Array.isArray(list)) throw new LlmError("bad-output", "The triage reply has no items list.");

  for (const raw of list as unknown[]) {
    if (typeof raw !== "object" || raw === null) continue;
    const { n, risk, reason } = raw as { n?: unknown; risk?: unknown; reason?: unknown };
    if (typeof n !== "number" || typeof risk !== "number" || !Number.isFinite(risk)) continue;
    const item = byNumber.get(n);
    if (!item || entries.has(item.id)) continue;
    const text = typeof reason === "string" ? reason.trim().slice(0, REASON_MAX).trim() : "";
    entries.set(item.id, {
      score: Math.min(100, Math.max(0, Math.round(risk))),
      reasons: text === "" ? [] : [text],
    });
  }
  return entries;
}

export async function rankWithModel(
  corpus: Corpus,
  client: LlmClient,
  opts: {
    now: string;
    limit?: number;
    /** Items whose prompt may go as an item's next message. Default: the items being ranked. */
    nextAllowed?: ReadonlySet<string>;
    signal?: AbortSignal;
    onProgress?: (p: TriageProgress) => void;
  },
): Promise<Ranking> {
  const taken = [...corpus.items].sort((a, b) => a.n - b.n).slice(0, opts.limit ?? DEFAULT_LIMIT);
  // The button says only the first items are sent, so a next message past the limit is not.
  const allowed = opts.nextAllowed ?? new Set(taken.map((item) => item.id));
  const next = new Map([...nextInConversation(corpus.items)].filter(([, following]) => allowed.has(following.id)));
  const batches: Item[][] = [];
  for (let i = 0; i < taken.length; i += BATCH_SIZE) batches.push(taken.slice(i, i + BATCH_SIZE));

  const entries: Record<string, RankEntry> = {};
  let fatal: unknown;
  let lastSkip: LlmError | undefined;
  let settled = 0;
  let nextBatch = 0;
  let done = 0;

  async function runBatch(batch: Item[]): Promise<void> {
    if (opts.signal?.aborted) throw new LlmError("aborted", "Triage was cancelled.");
    const user = batch.map((item) => describeItem(item, next.get(item.id))).join("\n\n");
    const response = await client.json({
      system: SYSTEM_PROMPT,
      user,
      schema: SCHEMA,
      schemaName: "triage",
      effort: "low",
      maxTokens: MAX_TOKENS,
      signal: opts.signal,
    });
    for (const [id, entry] of readEntries(response.value, batch)) entries[id] = entry;
  }

  async function worker(): Promise<void> {
    while (fatal === undefined && nextBatch < batches.length) {
      const batch = batches[nextBatch++] ?? [];
      try {
        await runBatch(batch);
        settled += 1;
      } catch (error) {
        if (!(error instanceof LlmError) || FATAL_KINDS.has(error.kind)) {
          fatal ??= error;
          return;
        }
        lastSkip = error;
      }
      if (fatal !== undefined) return;
      done += batch.length;
      opts.onProgress?.({ done, total: taken.length });
    }
  }

  await Promise.all(Array.from({ length: Math.min(MAX_IN_FLIGHT, batches.length) }, worker));

  if (fatal !== undefined) throw fatal;
  if (batches.length > 0 && settled === 0 && lastSkip) throw lastSkip;
  return { source: "model", model: client.config.model, createdAt: opts.now, entries };
}
