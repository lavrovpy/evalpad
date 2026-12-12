// Placeholder until the parser lands.
import type { Parser } from "../../contracts/items";

export const plainTextParser: Parser = {
  format: "plain-text",
  label: "Text with speaker labels",
  detect: () => 0,
  parse: () => ({ format: "plain-text", conversations: [], items: [], warnings: [] }),
};
