// Placeholder until the parser lands.
import type { Parser } from "../../contracts/items";

export const csvParser: Parser = {
  format: "csv",
  label: "CSV",
  detect: () => 0,
  parse: () => ({ format: "csv", conversations: [], items: [], warnings: [] }),
};
