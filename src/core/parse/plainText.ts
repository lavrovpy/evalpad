// Transcripts where every turn starts with a speaker label ("User:", "### Assistant", ...).
// Deliberately strict: anything else yields no items, and the app offers model-assisted parsing.
import type { ItemDraft, ParseResult, ParseWarning, Parser } from "../../contracts/items";
import { promptWithoutResponseWarning } from "./shared";

type Role = "prompt" | "response" | "system";

const HEAD_LENGTH = 20_000;

const WORD_LABELS: Record<string, Role> = {
  user: "prompt",
  human: "prompt",
  you: "prompt",
  me: "prompt",
  customer: "prompt",
  question: "prompt",
  prompt: "prompt",
  assistant: "response",
  ai: "response",
  bot: "response",
  chatgpt: "response",
  claude: "response",
  gemini: "response",
  copilot: "response",
  model: "response",
  agent: "response",
  answer: "response",
  response: "response",
  system: "system",
};
const LETTER_LABELS: Record<string, Role> = { q: "prompt", a: "response" };
/**
 * Labels that also start ordinary lines: a few-shot "Prompt:" and "Response:", a quiz's
 * "Question:", "Model: Corolla", a role-play's "Customer:". They mark turns only when the
 * transcript uses them as its own labels; anywhere else they are text.
 */
const GENERIC_LABELS = new Set([
  "question",
  "answer",
  "prompt",
  "response",
  "model",
  "agent",
  "customer",
  "me",
  "you",
  ...Object.keys(LETTER_LABELS),
]);

const ALTERNATION = [...Object.keys(WORD_LABELS), ...Object.keys(LETTER_LABELS)].join("|");
// "User: text", "**User:** text", "**User**: text"
const INLINE = new RegExp(`^ {0,3}(?:\\*\\*)?(${ALTERNATION})(?:\\*\\*:|:\\*\\*|:)[ \\t]*(.*)$`, "i");
// "### User", "## Assistant:"
const HEADING = new RegExp(`^ {0,3}#{1,6}[ \\t]*(?:\\*\\*)?(${ALTERNATION})(?:\\*\\*)?[ \\t]*:?[ \\t]*$`, "i");
const BRACKET = new RegExp(`^ {0,3}\\[(${ALTERNATION})\\][ \\t]*$`, "i");
// ChatGPT web copy: "You said:", "ChatGPT said:"
const SAID = new RegExp(`^ {0,3}(?:\\*\\*)?(${ALTERNATION}) said:(?:\\*\\*)?[ \\t]*$`, "i");
const FENCE = /^ {0,3}(```|~~~)/;

interface Turn {
  role: Role;
  /** The label, lower case: "user", "chatgpt", "q". */
  key: string;
  lines: string[];
}

function labelOf(line: string): { role: Role; key: string; rest: string } | undefined {
  const match = INLINE.exec(line) ?? HEADING.exec(line) ?? BRACKET.exec(line) ?? SAID.exec(line);
  if (!match) return undefined;
  const key = (match[1] ?? "").toLowerCase();
  const role = WORD_LABELS[key] ?? LETTER_LABELS[key];
  if (!role) return undefined;
  return { role, key, rest: match[2] ?? "" };
}

function splitTurns(text: string, accepts: (key: string) => boolean): Turn[] {
  const turns: Turn[] = [];
  let current: Turn | undefined;
  let inFence = false;
  let seenPrompt = false;
  for (const line of text.split(/\r?\n/)) {
    // Code that happens to contain "User: ..." must stay inside the turn it belongs to.
    if (FENCE.test(line)) inFence = !inFence;
    const label = inFence || FENCE.test(line) ? undefined : labelOf(line);
    // Only a system turn before the first prompt is kept, so a later "System:" line is text:
    // as a turn its words would be dropped.
    if (label && accepts(label.key) && !(label.role === "system" && seenPrompt)) {
      current = { role: label.role, key: label.key, lines: [label.rest] };
      turns.push(current);
      if (label.role === "prompt") seenPrompt = true;
    } else {
      current?.lines.push(line);
    }
  }
  return turns;
}

/**
 * The labels of the transcript's first exchange: its first prompt label, and the response
 * label after it. A generic response label gives way to a speaker name that answers before
 * the prompt label comes back, since that one is the transcript's own.
 */
function mainLabels(turns: Turn[]): Set<string> | undefined {
  const first = turns.findIndex((t) => t.role === "prompt");
  const prompt = turns[first];
  if (!prompt) return undefined;
  const after = turns.slice(first + 1);
  const responses = after.filter((t) => t.role === "response");
  const nextPrompt = after.findIndex((t) => t.key === prompt.key);
  const named = (nextPrompt === -1 ? after : after.slice(0, nextPrompt)).find(
    (t) => t.role === "response" && !GENERIC_LABELS.has(t.key),
  );
  const response = named ?? responses[0];
  return response ? new Set([prompt.key, response.key]) : undefined;
}

function labelledTurns(text: string): Turn[] {
  // Speaker names alone are enough for most transcripts, and then no common word is a label.
  const named = splitTurns(text, (key) => !GENERIC_LABELS.has(key));
  if (hasPromptThenResponse(named)) return named;

  // Q and A are too common as a lone letter: they count only when both appear.
  const all = splitTurns(text, () => true);
  const letters = all.some((t) => t.key === "q") && all.some((t) => t.key === "a");
  const usable = letters ? all : splitTurns(text, (key) => !(key in LETTER_LABELS));
  const main = mainLabels(usable);
  if (!main) return usable;
  return splitTurns(text, (key) => !GENERIC_LABELS.has(key) || main.has(key));
}

function hasPromptThenResponse(turns: Turn[]): boolean {
  const firstPrompt = turns.findIndex((t) => t.role === "prompt");
  return firstPrompt !== -1 && turns.slice(firstPrompt + 1).some((t) => t.role === "response");
}

function textOf(turn: Turn): string {
  return turn.lines.join("\n").trim();
}

function parse(text: string): ParseResult {
  const none: ParseResult = { format: "plain-text", conversations: [], items: [], warnings: [] };
  const turns = labelledTurns(text);
  if (!hasPromptThenResponse(turns)) return none;

  const system: string[] = [];
  const items: ItemDraft[] = [];
  let skipped = 0;
  let open: { prompt: string; responses: string[] } | undefined;
  // A message with no answer before the next one is part of what the next answer replies to.
  let unanswered: string | undefined;

  const close = () => {
    if (!open) return;
    if (open.responses.length === 0) {
      unanswered = open.prompt;
    } else {
      items.push({
        prompt: open.prompt,
        response: open.responses.join("\n\n"),
        conversationId: "text",
        turn: items.length,
      });
    }
    open = undefined;
  };

  for (const turn of turns) {
    const body = textOf(turn);
    if (turn.role === "system") {
      if (open === undefined && items.length === 0 && body !== "") system.push(body);
    } else if (turn.role === "prompt") {
      close();
      if (body !== "") {
        open = { prompt: unanswered === undefined ? body : `${unanswered}\n\n${body}`, responses: [] };
        unanswered = undefined;
      }
    } else if (open && body !== "") {
      open.responses.push(body);
    }
  }
  close();
  if (unanswered !== undefined) skipped += 1;

  if (items.length === 0) return none;

  const warnings: ParseWarning[] = [];
  if (skipped > 0) warnings.push(promptWithoutResponseWarning(skipped));
  return {
    format: "plain-text",
    conversations: [system.length > 0 ? { id: "text", system: system.join("\n\n") } : { id: "text" }],
    items,
    warnings,
  };
}

export const plainTextParser: Parser = {
  format: "plain-text",
  label: "Text with speaker labels",
  detect: (text) => (hasPromptThenResponse(labelledTurns(text.slice(0, HEAD_LENGTH))) ? 0.5 : 0),
  parse,
};
