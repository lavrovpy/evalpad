// Picks the parser for a paste or a file. Each parser says how sure it is that the text is
// its format; they are tried from most to least sure, and the first one that finds at
// least one prompt with a response wins.

import type { ParseOutcome, ParseResult, Parser } from "../../contracts/items";
import { chatgptExportParser } from "./chatgptExport";
import { claudeCodeParser } from "./claudeCode";
import { csvParser } from "./csv";
import { openaiMessagesParser } from "./openaiMessages";
import { plainTextParser } from "./plainText";
import { scoringRoundParser } from "./scoringRound";

export const PARSERS: Parser[] = [
  scoringRoundParser,
  claudeCodeParser,
  chatgptExportParser,
  openaiMessagesParser,
  csvParser,
  plainTextParser,
];

const UNRECOGNIZED_HINT =
  "No prompts and responses found. Supported without a key: Claude Code sessions (JSONL), a ChatGPT export (conversations.json), OpenAI-style messages (JSON or JSONL), CSV with prompt and response columns, text with speaker labels such as “User:” and “Assistant:”, and an evalpad scoring round (JSON).";

export function parseInput(text: string, fileName?: string): ParseOutcome {
  if (text.trim() === "") {
    return { ok: false, reason: "empty", hint: "Paste some chat history or drop a file." };
  }

  const candidates = PARSERS.map((parser) => ({ parser, score: parser.detect(text, fileName) }))
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);

  let firstEmpty: { result: ParseResult; parserLabel: string } | undefined;
  for (const { parser } of candidates) {
    const result = parser.parse(text, fileName);
    if (result.items.length > 0) return { ok: true, result, parserLabel: parser.label };
    firstEmpty ??= { result, parserLabel: parser.label };
  }

  // The best-matching format found nothing: its warnings say why, which beats a generic hint.
  const why = firstEmpty?.result.warnings[0]?.message;
  return {
    ok: false,
    reason: "unrecognized",
    hint: why ? `${why} ${UNRECOGNIZED_HINT}` : UNRECOGNIZED_HINT,
  };
}
