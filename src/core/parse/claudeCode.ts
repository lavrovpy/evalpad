// Placeholder until the parser lands.
import type { Parser } from "../../contracts/items";

export const claudeCodeParser: Parser = {
  format: "claude-code-jsonl",
  label: "Claude Code session (JSONL)",
  detect: () => 0,
  parse: () => ({ format: "claude-code-jsonl", conversations: [], items: [], warnings: [] }),
};
