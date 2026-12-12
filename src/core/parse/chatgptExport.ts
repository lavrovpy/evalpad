// Placeholder until the parser lands.
import type { Parser } from "../../contracts/items";

export const chatgptExportParser: Parser = {
  format: "chatgpt-export",
  label: "ChatGPT export (conversations.json)",
  detect: () => 0,
  parse: () => ({ format: "chatgpt-export", conversations: [], items: [], warnings: [] }),
};
