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
import {
  attachmentAnswerWarning,
  isRecord,
  type Json,
  promptWithoutResponseWarning,
  str,
  toolEvent,
  unreadableRecordWarning,
  unsupportedContentWarning,
} from "./shared";

const RESULT_TYPES = new Set([
  "execution_output",
  "tether_quote",
  "tether_browsing_display",
  "system_error",
  "text",
]);
const DETECT_HEAD = 64 * 1024;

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
  attachmentAnswers: number;
}

const hasStringPart = (content: Json): boolean =>
  Array.isArray(content.parts) && content.parts.some((p) => typeof p === "string" && p.trim() !== "");

/**
 * String parts and voice transcriptions joined with a newline; other non-string parts
 * (image and audio pointers) are counted.
 */
function partsText(content: Json, tally: Tally): string {
  const parts = Array.isArray(content.parts) ? content.parts : [];
  const texts: string[] = [];
  for (const part of parts) {
    if (typeof part === "string") texts.push(part);
    else if (
      isRecord(part) &&
      part.content_type === "audio_transcription" &&
      typeof part.text === "string"
    ) {
      texts.push(part.text);
    } else if (part !== null && part !== undefined) tally.attachments += 1;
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
  /** The last user turn held only images or files, and no answer to it has been counted yet. */
  let afterAttachment = false;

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
      const attachmentsBefore = tally.attachments;
      const prompt = partsText(content, tally).trim();
      if (prompt === "") {
        // A screenshot sent alone after an answer is a new turn with no words to review. Sent
        // before any answer, it belongs to the prompt still waiting for one.
        if (tally.attachments > attachmentsBefore && (!item || item.responseParts.length > 0)) {
          item = undefined;
          afterAttachment = true;
        }
        continue;
      }
      const timestamp = isoFromSeconds(message.create_time);
      item = { prompt, ...(timestamp !== undefined ? { timestamp } : {}), responseParts: [], tools: [] };
      prompts.push(item);
      afterAttachment = false;
      continue;
    }
    if (!item) {
      if (afterAttachment && author.role === "assistant" && recipient === "all" && hasStringPart(content)) {
        tally.attachmentAnswers += 1;
        afterAttachment = false;
      }
      continue;
    }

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
  // A message with no answer before the next one is part of what the next answer replies to.
  let unanswered: { prompt: string; tools: ToolEvent[] } | undefined;
  for (const open of prompts) {
    const { timestamp, model, responseParts } = open;
    const prompt = unanswered ? `${unanswered.prompt}\n\n${open.prompt}` : open.prompt;
    const tools = unanswered ? [...unanswered.tools, ...open.tools] : open.tools;
    const response = responseParts.join("\n\n").trim();
    if (response === "") {
      unanswered = { prompt, tools };
      continue;
    }
    unanswered = undefined;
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
  if (unanswered) tally.skipped += 1;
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

  const tally: Tally = { attachments: 0, skipped: 0, attachmentAnswers: 0 };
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
  if (unreadable > 0) warnings.push(unreadableRecordWarning(unreadable));
  if (tally.skipped > 0) warnings.push(promptWithoutResponseWarning(tally.skipped));
  if (tally.attachments > 0) warnings.push(unsupportedContentWarning(tally.attachments));
  if (tally.attachmentAnswers > 0) warnings.push(attachmentAnswerWarning(tally.attachmentAnswers));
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
