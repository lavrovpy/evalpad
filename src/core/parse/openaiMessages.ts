// OpenAI-style chat records: message arrays, request/response envelopes and prompt/response
// pairs, as one JSON document or as JSONL. Anthropic content blocks are accepted too.
import { TOOL_TEXT_MAX } from "../../contracts/items";
import type { Conversation, ItemDraft, ParseResult, ParseWarning, Parser, ToolEvent } from "../../contracts/items";

const HEAD_LENGTH = 20_000;

const SYSTEM_ROLES = new Set(["system", "developer"]);
const USER_ROLES = new Set(["user", "human"]);
const ASSISTANT_ROLES = new Set(["assistant", "ai", "model"]);
const TOOL_ROLES = new Set(["tool", "function"]);
const TEXT_PART_TYPES = new Set(["text", "input_text", "output_text"]);

const PROMPT_KEYS = ["prompt", "input", "question", "query", "user", "instruction"];
const RESPONSE_KEYS = ["response", "output", "answer", "completion", "assistant", "reply"];
const ENVELOPE_RESPONSE_KEYS = ["response", "completion", "output"];

type Json = Record<string, unknown>;
type Kind = "system" | "user" | "assistant" | "tool";

interface Message {
  kind: Kind;
  text: string;
  events: ToolEvent[];
  model?: string;
}

interface Out {
  conversations: Conversation[];
  items: ItemDraft[];
  bad: number;
  unsupported: number;
  skipped: number;
  conversationCount: number;
  usedIds: Set<string>;
  systemIds: Map<string, string>;
}

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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

function makeEvent(kind: ToolEvent["kind"], name: string, text: string): ToolEvent {
  if (text.length <= TOOL_TEXT_MAX) return { kind, name, text };
  let cut = text.slice(0, TOOL_TEXT_MAX);
  // A cut between the halves of a surrogate pair would leave a lone half in the text.
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return { kind, name, text: cut, truncated: true };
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
      events.push(makeEvent("call", name, jsonText(part.input)));
    } else if (type === "tool_result") {
      const id = str(part.tool_use_id);
      const name = (id === undefined ? undefined : names.get(id)) ?? "";
      events.push(makeEvent("result", name, readContent(part.content, out, names).text));
    } else if (typeof part.text === "string" && (type === "" || TEXT_PART_TYPES.has(type))) {
      texts.push(part.text);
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
    events.push(makeEvent("call", name, jsonText(fn.arguments)));
  }
  if (isRecord(raw.function_call)) {
    events.push(makeEvent("call", str(raw.function_call.name) ?? "", jsonText(raw.function_call.arguments)));
  }
  return events;
}

function readMessage(raw: unknown, out: Out, names: Map<string, string>): Message | undefined {
  if (!isRecord(raw)) return undefined;
  const kind = kindOf((str(raw.role) ?? "").trim().toLowerCase());
  if (kind === undefined) return undefined;

  const { text, events } = readContent(raw.content, out, names);
  const model = str(raw.model);
  if (kind === "tool") {
    const id = str(raw.tool_call_id);
    const name = (id === undefined ? undefined : names.get(id)) ?? str(raw.name) ?? "";
    return { kind, text: "", events: [makeEvent("result", name, text)] };
  }
  const message: Message = { kind, text, events: kind === "assistant" ? [...readToolCalls(raw, names), ...events] : events };
  if (model !== undefined && kind === "assistant") message.model = model;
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

  const close = () => {
    if (!open) return;
    if (open.responses.length === 0) {
      out.skipped += 1;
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
      open = { prompt: text, responses: [], tools: [] };
    } else if (message.kind === "assistant" && open) {
      if (text !== "") open.responses.push(text);
      if (message.model !== undefined) open.model = message.model;
    }
  }
  close();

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
  const prompt = firstString(value, PROMPT_KEYS);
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

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many.replace("{n}", String(count));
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
  if (out.bad > 0) {
    warnings.push({
      code: "bad-record",
      message: plural(out.bad, "1 record could not be read and was skipped.", "{n} records could not be read and were skipped."),
      count: out.bad,
    });
  }
  if (out.unsupported > 0) {
    warnings.push({
      code: "unsupported-content",
      message: plural(
        out.unsupported,
        "1 image, audio or other part cannot be shown and was left out.",
        "{n} image, audio or other parts cannot be shown and were left out.",
      ),
      count: out.unsupported,
    });
  }
  if (out.skipped > 0) {
    warnings.push({
      code: "prompt-without-response",
      message: plural(
        out.skipped,
        "1 prompt had no response after it and was skipped.",
        "{n} prompts had no response after them and were skipped.",
      ),
      count: out.skipped,
    });
  }
  result.warnings.push(...warnings);
  return result;
}

const PAIR_KEY = (keys: string[]) => new RegExp(`"(?:${keys.join("|")})"\\s*:`);
const PROMPT_KEY_MARK = PAIR_KEY(PROMPT_KEYS);
const RESPONSE_KEY_MARK = PAIR_KEY(RESPONSE_KEYS);

function detect(text: string): number {
  const head = text.slice(0, HEAD_LENGTH).replace(/^\uFEFF/, "").trimStart();
  const start = head.charAt(0);
  if (start !== "{" && start !== "[") return 0;

  const claudeCode = /"(?:parentUuid|sessionId)"/.test(head) && head.includes('"type"');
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
