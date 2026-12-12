// Parses a ChatGPT data export (conversations.json). Each conversation is a tree of
// messages; the one the user saw is the path from the root to current_node, and
// regenerated or edited branches off that path are left out.

import type {
  Conversation,
  ItemDraft,
  ParseResult,
  ParseWarning,
  Parser,
  ToolEvent,
} from "../../contracts/items";
import { TOOL_TEXT_MAX } from "../../contracts/items";

type Json = Record<string, unknown>;

const RESULT_TYPES = new Set([
  "execution_output",
  "tether_quote",
  "tether_browsing_display",
  "system_error",
  "text",
]);
const DETECT_HEAD = 64 * 1024;

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const str = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

/** Cuts at TOOL_TEXT_MAX without splitting a surrogate pair. */
function toolEvent(kind: ToolEvent["kind"], name: string, text: string): ToolEvent {
  if (text.length <= TOOL_TEXT_MAX) return { kind, name, text };
  let end = TOOL_TEXT_MAX;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return { kind, name, text: text.slice(0, end), truncated: true };
}

const counted = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

function isoFromSeconds(value: unknown): string | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const ms = value * 1000;
  // Beyond this a Date is invalid and toISOString throws.
  if (Math.abs(ms) > 8.64e15) return undefined;
  return new Date(ms).toISOString();
}

/** The messages the user saw, oldest first. */
function visiblePath(mapping: Json, currentNode: unknown): Json[] {
  const node = (id: unknown): Json | undefined => {
    if (typeof id !== "string" || !Object.hasOwn(mapping, id)) return undefined;
    const found = mapping[id];
    return isRecord(found) ? found : undefined;
  };
  const path: Json[] = [];
  const seen = new Set<string>();

  if (node(currentNode)) {
    let id = currentNode;
    while (typeof id === "string" && !seen.has(id)) {
      const current = node(id);
      if (!current) break;
      seen.add(id);
      path.push(current);
      id = current.parent;
    }
    return path.reverse();
  }

  let id: unknown = Object.keys(mapping).find((key) => {
    const candidate = node(key);
    return candidate !== undefined && node(candidate.parent) === undefined;
  });
  while (typeof id === "string" && !seen.has(id)) {
    const current = node(id);
    if (!current) break;
    seen.add(id);
    path.push(current);
    const children = Array.isArray(current.children) ? current.children.filter((c) => node(c)) : [];
    id = children.at(-1);
  }
  return path;
}

interface OpenItem {
  prompt: string;
  timestamp?: string;
  model?: string;
  responseParts: string[];
  tools: ToolEvent[];
}

interface Tally {
  attachments: number;
  skipped: number;
}

/** String parts joined with a newline; non-string parts (image pointers) are counted. */
function partsText(content: Json, tally: Tally): string {
  const parts = Array.isArray(content.parts) ? content.parts : [];
  const texts: string[] = [];
  for (const part of parts) {
    if (typeof part === "string") texts.push(part);
    else if (part !== null && part !== undefined) tally.attachments += 1;
  }
  return texts.join("\n");
}

function parseConversation(
  raw: Json,
  mapping: Json,
  index: number,
  tally: Tally,
): { conversation: Conversation; items: ItemDraft[] } {
  const conversation: Conversation = {
    id: str(raw.conversation_id) ?? str(raw.id) ?? `conv-${String(index + 1)}`,
  };
  const title = str(raw.title);
  if (title !== undefined) conversation.title = title;
  const startedAt = isoFromSeconds(raw.create_time);
  if (startedAt !== undefined) conversation.startedAt = startedAt;

  const prompts: OpenItem[] = [];
  let item: OpenItem | undefined;

  for (const node of visiblePath(mapping, raw.current_node)) {
    const message = node.message;
    if (!isRecord(message) || !isRecord(message.content)) continue;
    const content = message.content;
    const type = content.content_type;

    // Custom instructions arrive as a hidden message, so they are read before the hidden check.
    if (type === "user_editable_context") {
      const instructions = str(content.user_instructions)?.trim();
      if (instructions) conversation.system = instructions;
      continue;
    }
    const metadata = isRecord(message.metadata) ? message.metadata : {};
    if (metadata.is_visually_hidden_from_conversation === true) continue;
    const author = isRecord(message.author) ? message.author : {};
    const recipient = message.recipient ?? "all";

    if (author.role === "user") {
      if (type !== "text" && type !== "multimodal_text") continue;
      const prompt = partsText(content, tally).trim();
      if (prompt === "") continue;
      const timestamp = isoFromSeconds(message.create_time);
      item = { prompt, ...(timestamp !== undefined ? { timestamp } : {}), responseParts: [], tools: [] };
      prompts.push(item);
      continue;
    }
    if (!item) continue;

    if (author.role === "assistant") {
      const slug = str(metadata.model_slug);
      if (slug !== undefined) item.model ??= slug;
      if (type === "code" || recipient !== "all") {
        const callText = str(content.text) ?? partsText(content, tally);
        if (callText.trim() === "") continue;
        const name = typeof recipient === "string" && recipient !== "all" ? recipient : "";
        item.tools.push(toolEvent("call", name, callText));
      } else if (type === "text" || type === "multimodal_text") {
        const responseText = partsText(content, tally);
        if (responseText.trim() !== "") item.responseParts.push(responseText);
      }
    } else if (author.role === "tool" && typeof type === "string" && RESULT_TYPES.has(type)) {
      const resultText = str(content.text) ?? str(content.result) ?? partsText(content, tally);
      if (resultText.trim() === "") continue;
      item.tools.push(toolEvent("result", str(author.name) ?? "", resultText));
    }
  }

  const items: ItemDraft[] = [];
  for (const { prompt, timestamp, model, responseParts, tools } of prompts) {
    const response = responseParts.join("\n\n").trim();
    if (response === "") {
      tally.skipped += 1;
      continue;
    }
    items.push({
      prompt,
      response,
      conversationId: conversation.id,
      turn: items.length,
      ...(tools.length > 0 ? { tools } : {}),
      ...(timestamp !== undefined ? { timestamp } : {}),
      ...(model !== undefined ? { model } : {}),
    });
  }
  return { conversation, items };
}

function parse(text: string): ParseResult {
  const result: ParseResult = { format: "chatgpt-export", conversations: [], items: [], warnings: [] };
  let data: unknown;
  try {
    data = JSON.parse(text.startsWith("﻿") ? text.slice(1) : text);
  } catch {
    result.warnings.push({
      code: "bad-record",
      count: 1,
      message: "The text is not valid JSON, so no conversations could be read.",
    });
    return result;
  }

  const tally: Tally = { attachments: 0, skipped: 0 };
  let unreadable = 0;
  const list: unknown[] = Array.isArray(data) ? data : [data];
  list.forEach((raw, index) => {
    if (!isRecord(raw) || !isRecord(raw.mapping)) {
      unreadable += 1;
      return;
    }
    const { conversation, items } = parseConversation(raw, raw.mapping, index, tally);
    if (items.length === 0) return;
    result.conversations.push(conversation);
    result.items.push(...items);
  });

  const warnings: ParseWarning[] = result.warnings;
  if (unreadable > 0) {
    warnings.push({
      code: "bad-record",
      count: unreadable,
      message: `${counted(unreadable, "entry is", "entries are")} not a ChatGPT conversation and ${unreadable === 1 ? "was" : "were"} skipped.`,
    });
  }
  if (tally.skipped > 0) {
    warnings.push({
      code: "prompt-without-response",
      count: tally.skipped,
      message: `${counted(tally.skipped, "prompt has", "prompts have")} no response and ${tally.skipped === 1 ? "was" : "were"} skipped.`,
    });
  }
  if (tally.attachments > 0) {
    warnings.push({
      code: "unsupported-content",
      count: tally.attachments,
      message: `${counted(tally.attachments, "image or attachment was", "images or attachments were")} left out because ${tally.attachments === 1 ? "it" : "they"} cannot be shown.`,
    });
  }
  return result;
}

function detect(text: string, fileName?: string): number {
  const head = text.slice(0, DETECT_HEAD).trimStart();
  if (!head.startsWith("[") && !head.startsWith("{")) return 0;
  const baseName = fileName?.split(/[\\/]/).pop()?.toLowerCase();
  if (baseName === "conversations.json") return 1;
  // Quoted keys followed by a colon, so the same words inside a JSON string (escaped quotes) do not count.
  const hasKey = (key: string) => new RegExp(`"${key}"\\s*:`).test(head);
  return hasKey("mapping") && (hasKey("current_node") || hasKey("author")) ? 0.95 : 0;
}

export const chatgptExportParser: Parser = {
  format: "chatgpt-export",
  label: "ChatGPT export (conversations.json)",
  detect,
  parse: (text) => parse(text),
};
