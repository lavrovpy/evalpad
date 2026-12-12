// CSV, semicolon-separated and tab-separated files with a prompt column and a response column.
import type { Conversation, ItemDraft, ParseResult, ParseWarning, Parser } from "../../contracts/items";
import { promptWithoutResponseWarning } from "./shared";

const HEAD_LENGTH = 20_000;
const DELIMITERS = [",", ";", "\t"];

const PROMPT_NAMES = [
  "prompt",
  "input",
  "question",
  "query",
  "user",
  "usermessage",
  "userinput",
  "instruction",
  "request",
  "message",
];
const RESPONSE_NAMES = [
  "response",
  "output",
  "answer",
  "completion",
  "assistant",
  "assistantmessage",
  "reply",
  "modeloutput",
  "generated",
];
const SYSTEM_NAMES = ["system", "systemprompt", "instructions"];
const CONVERSATION_NAMES = ["conversationid", "sessionid", "threadid", "chatid"];
const MODEL_NAMES = ["model"];
const TIME_NAMES = ["timestamp", "createdat", "time", "date"];

function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

function readRows(text: string, delimiter: string, maxRows: number): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;
  let fieldStart = true;
  // Distinguishes a blank line (skipped) from a row of empty cells such as ",,".
  let touched = false;

  const endRow = () => {
    if (touched) {
      row.push(cell);
      rows.push(row);
    }
    row = [];
    cell = "";
    fieldStart = true;
    touched = false;
  };

  let i = 0;
  while (i < text.length && rows.length < maxRows) {
    const ch = text.charAt(i);
    if (inQuotes) {
      if (ch === '"') {
        if (text.charAt(i + 1) === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        inQuotes = false;
      } else {
        cell += ch;
      }
      i += 1;
      continue;
    }
    if (ch === "\r" || ch === "\n") {
      i += ch === "\r" && text.charAt(i + 1) === "\n" ? 2 : 1;
      endRow();
      continue;
    }
    touched = true;
    if (ch === delimiter) {
      row.push(cell);
      cell = "";
      fieldStart = true;
    } else if (ch === '"' && fieldStart) {
      inQuotes = true;
      fieldStart = false;
    } else {
      cell += ch;
      fieldStart = false;
    }
    i += 1;
  }
  if (rows.length < maxRows) endRow();
  return rows;
}

/** RFC 4180 rows of cells. The delimiter is whichever of , ; tab splits the header line into most cells. */
export function parseCsvRows(text: string): string[][] {
  const body = stripBom(text);
  let delimiter = ",";
  let best = 0;
  for (const candidate of DELIMITERS) {
    const cells = readRows(body, candidate, 1)[0]?.length ?? 0;
    if (cells > best) {
      best = cells;
      delimiter = candidate;
    }
  }
  return readRows(body, delimiter, Infinity);
}

function normalizeName(name: string): string {
  return name.trim().toLowerCase().replace(/[\s\-_]+/g, "");
}

function findColumn(names: string[], candidates: string[]): number {
  for (const candidate of candidates) {
    const index = names.indexOf(candidate);
    if (index !== -1) return index;
  }
  return -1;
}

function findColumns(header: string[]) {
  const names = header.map(normalizeName);
  // Next to a message column, "user" names the speaker, not what they wrote.
  const prompt = findColumn(names, names.includes("message") ? PROMPT_NAMES.filter((n) => n !== "user") : PROMPT_NAMES);
  return {
    prompt,
    // In the instruction/input/output layout the instruction is the request and the input its material.
    instruction: names[prompt] === "input" ? names.indexOf("instruction") : -1,
    response: findColumn(names, RESPONSE_NAMES),
    system: findColumn(names, SYSTEM_NAMES),
    conversation: findColumn(names, CONVERSATION_NAMES),
    model: findColumn(names, MODEL_NAMES),
    time: findColumn(names, TIME_NAMES),
  };
}

function cellAt(row: string[], index: number): string {
  return index === -1 ? "" : (row[index] ?? "");
}

function emptyResult(warnings: ParseWarning[]): ParseResult {
  return { format: "csv", conversations: [], items: [], warnings };
}

function missingColumnsWarning(header: string[], hasPrompt: boolean, hasResponse: boolean): ParseWarning {
  const missing =
    !hasPrompt && !hasResponse ? "prompt and response columns" : !hasPrompt ? "prompt column" : "response column";
  const found = header.map((name) => name.trim()).filter((name) => name !== "");
  const tail = found.length > 0 ? `This file has: ${found.join(", ")}.` : "This file has no column names.";
  return { code: "bad-record", message: `No ${missing} found. ${tail}`, count: 1 };
}

function isoOrUndefined(cell: string): string | undefined {
  const trimmed = cell.trim();
  if (trimmed === "") return undefined;
  const date = new Date(trimmed);
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
}

function parse(text: string): ParseResult {
  const rows = parseCsvRows(text);
  const header = rows[0];
  if (!header) return emptyResult([{ code: "bad-record", message: "The file is empty.", count: 1 }]);

  const columns = findColumns(header);
  if (columns.prompt === -1 || columns.response === -1) {
    return emptyResult([missingColumnsWarning(header, columns.prompt !== -1, columns.response !== -1)]);
  }

  const items: ItemDraft[] = [];
  const conversations = new Map<string, Conversation>();
  const turns = new Map<string, number>();
  const systemIds = new Map<string, string>();
  let withoutPrompt = 0;
  let withoutResponse = 0;

  for (const row of rows.slice(1)) {
    const input = cellAt(row, columns.prompt).trim();
    const instruction = cellAt(row, columns.instruction).trim();
    const prompt = instruction === "" ? input : input === "" ? instruction : `${instruction}\n\n${input}`;
    const response = cellAt(row, columns.response).trim();
    if (prompt === "") {
      withoutPrompt += 1;
      continue;
    }
    if (response === "") {
      withoutResponse += 1;
      continue;
    }

    const item: ItemDraft = { prompt, response };
    const system = cellAt(row, columns.system).trim();
    const model = cellAt(row, columns.model).trim();
    const timestamp = isoOrUndefined(cellAt(row, columns.time));
    if (model !== "") item.model = model;
    if (timestamp) item.timestamp = timestamp;

    let conversationId = columns.conversation === -1 ? "" : cellAt(row, columns.conversation).trim();
    if (conversationId !== "") {
      const turn = turns.get(conversationId) ?? 0;
      turns.set(conversationId, turn + 1);
      item.turn = turn;
    } else if (system !== "") {
      // Rows are not a dialogue here, so the conversation only carries the system text and items get no turn.
      conversationId = systemIds.get(system) ?? `system-${systemIds.size + 1}`;
      systemIds.set(system, conversationId);
    }

    if (conversationId !== "") {
      item.conversationId = conversationId;
      let conversation = conversations.get(conversationId);
      if (!conversation) {
        conversation = { id: conversationId };
        conversations.set(conversationId, conversation);
      }
      if (system !== "") conversation.system ??= system;
      if (model !== "") conversation.model ??= model;
    }
    items.push(item);
  }

  const warnings: ParseWarning[] = [];
  if (withoutPrompt > 0) {
    warnings.push({
      code: "bad-record",
      message: withoutPrompt === 1 ? "1 row had no prompt and was skipped." : `${withoutPrompt} rows had no prompt and were skipped.`,
      count: withoutPrompt,
    });
  }
  if (withoutResponse > 0) warnings.push(promptWithoutResponseWarning(withoutResponse));
  return { format: "csv", conversations: [...conversations.values()], items, warnings };
}

function detect(text: string, fileName?: string): number {
  const head = stripBom(text.slice(0, HEAD_LENGTH));
  const firstLine = head.split(/\r\n|\n|\r/).find((line) => line.trim() !== "") ?? "";
  const header = parseCsvRows(firstLine)[0] ?? [];
  if (header.length >= 2) {
    const columns = findColumns(header);
    if (columns.prompt !== -1 && columns.response !== -1) return 0.8;
  }
  return fileName !== undefined && /\.(csv|tsv)$/i.test(fileName) ? 0.3 : 0;
}

export const csvParser: Parser = {
  format: "csv",
  label: "CSV with prompt and response columns",
  detect,
  parse,
};
