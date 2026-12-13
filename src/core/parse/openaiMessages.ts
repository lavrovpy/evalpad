// OpenAI-style chat records: message arrays, request/response envelopes and prompt/response
// pairs, as one JSON document or as JSONL. Anthropic content blocks are accepted too.
import type { Conversation, ItemDraft, ParseResult, ParseWarning, Parser, ToolEvent } from "../../contracts/items";
import {
  attachmentAnswerWarning,
  isRecord,
  type Json,
  promptWithoutResponseWarning,
  toolEvent,
  unreadableRecordWarning,
  unsupportedContentWarning,
} from "./shared";

const HEAD_LENGTH = 20_000;

const SYSTEM_ROLES = new Set(["system", "developer"]);
const USER_ROLES = new Set(["user", "human"]);
const ASSISTANT_ROLES = new Set(["assistant", "ai", "model"]);
const TOOL_ROLES = new Set(["tool", "function"]);
const TEXT_PART_TYPES = new Set(["text", "input_text", "output_text"]);

const PROMPT_KEYS = ["prompt", "input", "question", "query", "user", "instruction"];
const RESPONSE_KEYS = ["response", "output", "answer", "completion", "assistant", "reply"];
const ENVELOPE_RESPONSE_KEYS = ["response", "completion", "output"];

type Kind = "system" | "user" | "assistant" | "tool";

interface Message {
  kind: Kind;
  text: string;
  events: ToolEvent[];
  model?: string;
  /** A user message of only images, audio or files: a turn with no words to review. */
  attachmentOnly?: boolean;
}

interface Out {
  conversations: Conversation[];
  items: ItemDraft[];
  bad: number;
  unsupported: number;
  skipped: number;
  attachmentAnswers: number;
  conversationCount: number;
  usedIds: Set<string>;
  systemIds: Map<string, string>;
}

function str(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function idOf(value: unknown): string | undefined {
  if (typeof value === "string" && value !== "") return value;
  return typeof value === "number" && Number.isFinite(value) ? String(value) : undefined;
}

function firstString(record: Json, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = str(record[key]);
    if (value !== undefined) return value;
  }
  return undefined;
}

/**
 * The prompt of a pair record. Empty fields are passed over. In the instruction/input/output
 * layout the instruction is the request and the input its material, so both are kept.
 */
function pairPrompt(record: Json): string | undefined {
  const key = PROMPT_KEYS.find((k) => (str(record[k]) ?? "").trim() !== "");
  if (key === undefined) return undefined;
  const text = str(record[key]) ?? "";
  const instruction = str(record.instruction)?.trim() ?? "";
  return key === "input" && instruction !== "" ? `${instruction}\n\n${text.trim()}` : text;
}

function jsonText(value: unknown): string {
  if (typeof value === "string") return value;
  return value === undefined ? "" : (JSON.stringify(value) ?? "");
}

function readContent(
  content: unknown,
  out: Out,
  names: Map<string, string>,
): { text: string; events: ToolEvent[] } {
  if (typeof content === "string") return { text: content, events: [] };
  if (!Array.isArray(content)) return { text: "", events: [] };

  const texts: string[] = [];
  const events: ToolEvent[] = [];
  for (const part of content) {
    if (typeof part === "string") {
      texts.push(part);
      continue;
    }
    if (!isRecord(part)) {
      out.unsupported += 1;
      continue;
    }
    const type = str(part.type) ?? "";
    if (type === "tool_use") {
      const name = str(part.name) ?? "";
      const id = str(part.id);
      if (id !== undefined) names.set(id, name);
      events.push(toolEvent("call", name, jsonText(part.input)));
    } else if (type === "tool_result") {
      const id = str(part.tool_use_id);
      const name = (id === undefined ? undefined : names.get(id)) ?? "";
      events.push(toolEvent("result", name, readContent(part.content, out, names).text));
    } else if (typeof part.text === "string" && (type === "" || TEXT_PART_TYPES.has(type))) {
      texts.push(part.text);
    } else if (type === "refusal" && typeof part.refusal === "string") {
      texts.push(part.refusal);
    } else {
      out.unsupported += 1;
    }
  }
  return { text: texts.join("\n"), events };
}

function kindOf(role: string): Kind | undefined {
  if (SYSTEM_ROLES.has(role)) return "system";
  if (USER_ROLES.has(role)) return "user";
  if (ASSISTANT_ROLES.has(role)) return "assistant";
  if (TOOL_ROLES.has(role)) return "tool";
  return undefined;
}

function readToolCalls(raw: Json, names: Map<string, string>): ToolEvent[] {
  const events: ToolEvent[] = [];
  const calls = Array.isArray(raw.tool_calls) ? raw.tool_calls : [];
  for (const call of calls) {
    if (!isRecord(call)) continue;
    const fn = isRecord(call.function) ? call.function : call;
    const name = str(fn.name) ?? "";
    const id = str(call.id);
    if (id !== undefined) names.set(id, name);
    events.push(toolEvent("call", name, jsonText(fn.arguments)));
  }
  if (isRecord(raw.function_call)) {
    events.push(toolEvent("call", str(raw.function_call.name) ?? "", jsonText(raw.function_call.arguments)));
  }
  return events;
}

function readMessage(raw: unknown, out: Out, names: Map<string, string>): Message | undefined {
  if (!isRecord(raw)) return undefined;
  const kind = kindOf((str(raw.role) ?? "").trim().toLowerCase());
  if (kind === undefined) return undefined;

  const unsupportedBefore = out.unsupported;
  const content = readContent(raw.content, out, names);
  const { events } = content;
  // Structured outputs put a refusal in its own field and leave the content null.
  const refusal = kind === "assistant" && content.text.trim() === "" ? str(raw.refusal) : undefined;
  const text = refusal ?? content.text;
  const model = str(raw.model);
  if (kind === "tool") {
    const id = str(raw.tool_call_id);
    const name = (id === undefined ? undefined : names.get(id)) ?? str(raw.name) ?? "";
    return { kind, text: "", events: [toolEvent("result", name, text)] };
  }
  const message: Message = { kind, text, events: kind === "assistant" ? [...readToolCalls(raw, names), ...events] : events };
  if (model !== undefined && kind === "assistant") message.model = model;
  if (kind === "user" && text.trim() === "" && events.length === 0 && out.unsupported > unsupportedBefore) {
    message.attachmentOnly = true;
  }
  return message;
}

/** The response of an envelope, as a message-like value, or undefined when it holds nothing usable. */
function responseMessage(raw: unknown): { message: unknown; model?: string } | undefined {
  if (typeof raw === "string") return { message: { role: "assistant", content: raw } };
  if (!isRecord(raw)) return undefined;
  const model = str(raw.model);
  const withModel = (message: unknown) => (model === undefined ? { message } : { message, model });
  if (typeof raw.role === "string") return withModel(raw);
  const choice = Array.isArray(raw.choices) ? raw.choices[0] : undefined;
  if (isRecord(choice) && isRecord(choice.message)) return withModel(choice.message);
  if (isRecord(raw.message)) return withModel(raw.message);
  if (typeof raw.content === "string" || Array.isArray(raw.content)) {
    return withModel({ role: "assistant", content: raw.content });
  }
  return undefined;
}

interface Meta {
  id?: string;
  title?: string;
  model?: string;
}

function metaOf(...records: (Json | undefined)[]): Meta {
  const meta: Meta = {};
  for (const record of records) {
    if (!record) continue;
    meta.id ??= idOf(record.id) ?? idOf(record.conversation_id);
    meta.title ??= str(record.title) ?? str(record.name);
    meta.model ??= str(record.model);
  }
  return meta;
}

function uniqueId(base: string, out: Out): string {
  let id = base;
  for (let n = 2; out.usedIds.has(id); n += 1) id = `${base}-${n}`;
  out.usedIds.add(id);
  return id;
}

function addConversation(rawMessages: unknown[], rawResponse: unknown, meta: Meta, out: Out): void {
  out.conversationCount += 1;
  const id = uniqueId(meta.id ?? `conv-${out.conversationCount}`, out);
  const names = new Map<string, string>();
  let model = meta.model;

  const messages: Message[] = [];
  for (const raw of rawMessages) {
    const message = readMessage(raw, out, names);
    if (message) messages.push(message);
    else out.bad += 1;
  }
  if (rawResponse !== undefined && rawResponse !== null) {
    const response = responseMessage(rawResponse);
    const message = response ? readMessage(response.message, out, names) : undefined;
    if (message) {
      messages.push(message);
      model ??= response?.model;
    } else {
      out.bad += 1;
    }
  }

  const system: string[] = [];
  const items: ItemDraft[] = [];
  let open: { prompt: string; responses: string[]; tools: ToolEvent[]; model?: string } | undefined;
  // A message with no answer before the next one is part of what the next answer replies to.
  let unanswered: { prompt: string; tools: ToolEvent[] } | undefined;

  const close = () => {
    if (!open) return;
    if (open.responses.length === 0) {
      unanswered = { prompt: open.prompt, tools: open.tools };
    } else {
      const item: ItemDraft = {
        prompt: open.prompt,
        response: open.responses.join("\n\n"),
        conversationId: id,
        turn: items.length,
      };
      if (open.tools.length > 0) item.tools = open.tools;
      const itemModel = open.model ?? model;
      if (itemModel !== undefined) item.model = itemModel;
      items.push(item);
    }
    open = undefined;
  };

  /** The last user turn held only attachments, and no answer to it has been counted yet. */
  let afterAttachment = false;
  for (const message of messages) {
    const text = message.text.trim();
    if (message.kind === "system") {
      if (text !== "") system.push(text);
      continue;
    }
    // Tool results that ride in a user message answer the item that is still open.
    if (open) open.tools.push(...message.events);
    if (message.kind === "user" && text !== "") {
      close();
      open = unanswered
        ? { prompt: `${unanswered.prompt}\n\n${text}`, responses: [], tools: unanswered.tools }
        : { prompt: text, responses: [], tools: [] };
      unanswered = undefined;
      afterAttachment = false;
    } else if (message.attachmentOnly === true) {
      // An image sent alone after an answer is a new turn with no words to review. Sent
      // before any answer, it belongs to the prompt still waiting for one.
      if (!open || open.responses.length > 0) {
        close();
        afterAttachment = true;
      }
    } else if (message.kind === "assistant" && open) {
      if (text !== "") open.responses.push(text);
      if (message.model !== undefined) open.model = message.model;
    } else if (message.kind === "assistant" && afterAttachment && text !== "") {
      out.attachmentAnswers += 1;
      afterAttachment = false;
    }
  }
  close();
  if (unanswered) out.skipped += 1;

  if (items.length === 0) return;
  const conversation: Conversation = { id };
  if (meta.title !== undefined) conversation.title = meta.title;
  if (system.length > 0) conversation.system = system.join("\n\n");
  if (model !== undefined) conversation.model = model;
  out.conversations.push(conversation);
  out.items.push(...items);
}

function addPair(record: Json, prompt: string, response: string, out: Out): void {
  const trimmedPrompt = prompt.trim();
  const trimmedResponse = response.trim();
  if (trimmedPrompt === "") {
    out.bad += 1;
    return;
  }
  if (trimmedResponse === "") {
    out.skipped += 1;
    return;
  }
  const item: ItemDraft = { prompt: trimmedPrompt, response: trimmedResponse };
  const model = str(record.model);
  if (model !== undefined) item.model = model;

  // An item without a conversation has nowhere to keep its system text, so one carries it.
  const system = str(record.system)?.trim() ?? "";
  if (system !== "") {
    let id = out.systemIds.get(system);
    if (id === undefined) {
      id = uniqueId(`system-${out.systemIds.size + 1}`, out);
      out.systemIds.set(system, id);
      out.conversations.push({ id, system });
    }
    item.conversationId = id;
  }
  out.items.push(item);
}

function isMessageLike(value: unknown): value is Json {
  return isRecord(value) && typeof value.role === "string" && !Array.isArray(value.messages);
}

function addRecord(value: unknown, out: Out): void {
  if (Array.isArray(value)) {
    addConversation(value, undefined, {}, out);
    return;
  }
  if (!isRecord(value)) {
    out.bad += 1;
    return;
  }
  if (Array.isArray(value.messages)) {
    const response = ENVELOPE_RESPONSE_KEYS.map((key) => value[key]).find((v) => v !== undefined);
    addConversation(value.messages, response, metaOf(value), out);
    return;
  }
  if (isRecord(value.request) && Array.isArray(value.request.messages)) {
    addConversation(value.request.messages, value.response, metaOf(value, value.request), out);
    return;
  }
  if (isRecord(value.input) && Array.isArray(value.input.messages)) {
    const response = ["output", ...ENVELOPE_RESPONSE_KEYS].map((key) => value[key]).find((v) => v !== undefined);
    addConversation(value.input.messages, response, metaOf(value, value.input), out);
    return;
  }
  const prompt = pairPrompt(value);
  const response = firstString(value, RESPONSE_KEYS);
  if (prompt !== undefined && response !== undefined) {
    addPair(value, prompt, response, out);
    return;
  }
  out.bad += 1;
}

/** Message objects that sit side by side (an array, or JSONL lines) are one conversation. */
function addValues(values: unknown[], out: Out): void {
  let run: unknown[] = [];
  const flush = () => {
    if (run.length > 0) addConversation(run, undefined, {}, out);
    run = [];
  };
  for (const value of values) {
    if (isMessageLike(value)) {
      run.push(value);
    } else {
      flush();
      addRecord(value, out);
    }
  }
  flush();
}

function parse(text: string): ParseResult {
  const result: ParseResult = { format: "openai-messages", conversations: [], items: [], warnings: [] };
  const body = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  const out: Out = {
    conversations: result.conversations,
    items: result.items,
    bad: 0,
    unsupported: 0,
    skipped: 0,
    attachmentAnswers: 0,
    conversationCount: 0,
    usedIds: new Set(),
    systemIds: new Map(),
  };

  let values: unknown[] = [];
  let whole: { value: unknown } | undefined;
  try {
    whole = { value: JSON.parse(body) as unknown };
  } catch {
    whole = undefined;
  }

  if (whole) {
    values = Array.isArray(whole.value) ? whole.value : [whole.value];
  } else {
    let badLines = 0;
    for (const line of body.split(/\r?\n/)) {
      if (line.trim() === "") continue;
      try {
        values.push(JSON.parse(line) as unknown);
      } catch {
        badLines += 1;
      }
    }
    if (values.length === 0) {
      result.warnings.push({
        code: "bad-record",
        message: "This text is not valid JSON or JSONL, so no messages could be read.",
        count: Math.max(badLines, 1),
      });
      return result;
    }
    out.bad += badLines;
  }

  addValues(values, out);

  const warnings: ParseWarning[] = [];
  if (out.bad > 0) warnings.push(unreadableRecordWarning(out.bad));
  if (out.unsupported > 0) warnings.push(unsupportedContentWarning(out.unsupported));
  if (out.attachmentAnswers > 0) warnings.push(attachmentAnswerWarning(out.attachmentAnswers));
  if (out.skipped > 0) warnings.push(promptWithoutResponseWarning(out.skipped));
  result.warnings.push(...warnings);
  return result;
}

const PAIR_KEY = (keys: string[]) => new RegExp(`"(?:${keys.join("|")})"\\s*:`);
const PROMPT_KEY_MARK = PAIR_KEY(PROMPT_KEYS);
const RESPONSE_KEY_MARK = PAIR_KEY(RESPONSE_KEYS);

/**
 * A Claude Code transcript line: `{"type": "user" | "assistant", "message": {...}}`. Tested by
 * shape, not by key names: app logs also call their session field sessionId, and every typed
 * content part or tool call carries a "type".
 */
function isClaudeCodeLine(line: string): boolean {
  if (!line.trimStart().startsWith("{")) return false;
  let record: unknown;
  try {
    record = JSON.parse(line);
  } catch {
    return false;
  }
  return isRecord(record) && (record.type === "user" || record.type === "assistant") && isRecord(record.message);
}

function detect(text: string): number {
  const head = text.slice(0, HEAD_LENGTH).replace(/^\uFEFF/, "").trimStart();
  const start = head.charAt(0);
  if (start !== "{" && start !== "[") return 0;

  const claudeCode = head.split("\n").some(isClaudeCodeLine);
  const chatgpt = head.includes('"mapping"') && (head.includes('"current_node"') || head.includes('"create_time"'));
  if (claudeCode || chatgpt) return 0;

  const hasRole = head.includes('"role"');
  if ((head.includes('"messages"') && hasRole) || (hasRole && head.includes('"content"'))) return 0.8;
  if (PROMPT_KEY_MARK.test(head) && RESPONSE_KEY_MARK.test(head)) return 0.6;
  return 0;
}

export const openaiMessagesParser: Parser = {
  format: "openai-messages",
  label: "OpenAI-style messages (JSON or JSONL)",
  detect,
  parse,
};
