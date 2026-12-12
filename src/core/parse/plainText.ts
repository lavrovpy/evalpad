// Transcripts where every turn starts with a speaker label ("User:", "### Assistant", ...).
// Deliberately strict: anything else yields no items, and the app offers model-assisted parsing.
import type { ItemDraft, ParseResult, ParseWarning, Parser } from "../../contracts/items";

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
  lines: string[];
  letter: boolean;
}

function labelOf(line: string): { role: Role; letter: boolean; rest: string } | undefined {
  const match = INLINE.exec(line) ?? HEADING.exec(line) ?? BRACKET.exec(line) ?? SAID.exec(line);
  if (!match) return undefined;
  const key = (match[1] ?? "").toLowerCase();
  const letterRole = LETTER_LABELS[key];
  const role = WORD_LABELS[key] ?? letterRole;
  if (!role) return undefined;
  return { role, letter: letterRole !== undefined, rest: match[2] ?? "" };
}

function splitTurns(text: string, allowLetters: boolean): Turn[] {
  const turns: Turn[] = [];
  let current: Turn | undefined;
  let inFence = false;
  for (const line of text.split(/\r?\n/)) {
    // Code that happens to contain "User: ..." must stay inside the turn it belongs to.
    if (FENCE.test(line)) inFence = !inFence;
    const label = inFence || FENCE.test(line) ? undefined : labelOf(line);
    if (label && (allowLetters || !label.letter)) {
      current = { role: label.role, lines: [label.rest], letter: label.letter };
      turns.push(current);
    } else {
      current?.lines.push(line);
    }
  }
  return turns;
}

/** Q and A are too common as a lone letter: they count only when both appear. */
function labelledTurns(text: string): Turn[] {
  const turns = splitTurns(text, true);
  const hasQ = turns.some((t) => t.letter && t.role === "prompt");
  const hasA = turns.some((t) => t.letter && t.role === "response");
  return hasQ && hasA ? turns : splitTurns(text, false);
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

  const close = () => {
    if (!open) return;
    if (open.responses.length === 0) {
      skipped += 1;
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
      if (body !== "") open = { prompt: body, responses: [] };
    } else if (open && body !== "") {
      open.responses.push(body);
    }
  }
  close();

  if (items.length === 0) return none;

  const warnings: ParseWarning[] = [];
  if (skipped > 0) {
    warnings.push({
      code: "prompt-without-response",
      message:
        skipped === 1
          ? "1 prompt had no response after it and was skipped."
          : `${skipped} prompts had no response after them and were skipped.`,
      count: skipped,
    });
  }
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
