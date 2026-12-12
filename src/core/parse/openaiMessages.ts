// Placeholder until the parser lands.
import type { Parser } from "../../contracts/items";

export const openaiMessagesParser: Parser = {
  format: "openai-messages",
  label: "OpenAI-style messages",
  detect: () => 0,
  parse: () => ({ format: "openai-messages", conversations: [], items: [], warnings: [] }),
};
