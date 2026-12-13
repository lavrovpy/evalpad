// Parses a Claude Code session transcript (~/.claude/projects/<project>/<session>.jsonl):
// one JSON record per line, with one assistant turn usually spread over several lines.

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
  promptWithoutResponseWarning,
  responseWithoutPromptWarning,
  str,
  toolEvent,
  unreadableRecordWarning,
  unsupportedContentWarning,
} from "./shared";

// Claude Code stores machine text it injects (hook output, slash-command echoes, shell
// escapes, reminders) as user content. A block starting with one of these is not the
// user's words.
const INJECTED_PREFIXES = [
  "<task-notification>",
  "<local-command-caveat>",
  "<local-command-stdout>",
  "<local-command-stderr>",
  "<command-name>",
  "<command-message>",
  "<command-args>",
  "<system-reminder>",
  "<bash-input>",
  "<bash-stdout>",
  "<user-prompt-submit-hook>",
  "[Request interrupted",
];

const SYNTHETIC_MODEL = "<synthetic>";
const DEFAULT_SESSION = "session";
const DETECT_MAX_LINES = 50;
const DETECT_MAX_CHARS = 1_000_000;

const COMMAND_NAME = /<command-name>([\s\S]*?)<\/command-name>/;
const COMMAND_ARGS = /<command-args>([\s\S]*?)<\/command-args>/;

const isInjected = (text: string): boolean => {
  const head = text.trimStart();
  return INJECTED_PREFIXES.some((prefix) => head.startsWith(prefix));
};

interface OpenItem {
  prompt: string;
  conversationId: string;
  timestamp?: string;
  model?: string;
  responseParts: string[];
  tools: ToolEvent[];
  /** A slash command. Local ones (/model, /clear) get no model text, so an empty one is not a skipped prompt. */
  command?: boolean;
}

interface SessionState {
  conversation: Conversation;
  open?: OpenItem;
  /** The last user turn held only images, so the answer after it goes with no prompt. */
  afterAttachment: boolean;
  /** Assistant text with no open item has been counted since the last user turn. */
  strayCounted: boolean;
}

/**
 * A slash command as the user ran it ("/review src/csv.ts"), from the tags Claude Code
 * records. The expanded prompt the model saw follows on an isMeta line, which is skipped.
 */
function commandPrompt(content: unknown): string | undefined {
  const texts =
    typeof content === "string"
      ? [content]
      : Array.isArray(content)
        ? content.filter(isRecord).filter((block) => block.type === "text").map((block) => str(block.text) ?? "")
        : [];
  for (const text of texts) {
    if (!isInjected(text)) continue;
    const name = COMMAND_NAME.exec(text)?.[1]?.trim();
    if (!name) continue;
    const args = COMMAND_ARGS.exec(text)?.[1]?.trim() ?? "";
    return args === "" ? name : `${name} ${args}`;
  }
  return undefined;
}

const isImageOnly = (content: unknown): boolean =>
  Array.isArray(content) &&
  content.some((block) => isRecord(block) && block.type === "image") &&
  !content.some((block) => isRecord(block) && block.type === "tool_result");

/** The user's own words in a user line, or undefined when the line is not a prompt. */
function promptText(content: unknown): string | undefined {
  if (typeof content === "string") {
    if (isInjected(content)) return undefined;
    const text = content.trim();
    return text === "" ? undefined : text;
  }
  if (!Array.isArray(content)) return undefined;
  const texts: string[] = [];
  for (const block of content) {
    if (!isRecord(block) || block.type !== "text") continue;
    const text = str(block.text);
    if (text === undefined || text.trim() === "" || isInjected(text)) continue;
    texts.push(text);
  }
  const joined = texts.join("\n\n").trim();
  return joined === "" ? undefined : joined;
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter(isRecord)
    .filter((block) => block.type === "text")
    .map((block) => str(block.text) ?? "")
    .join("\n");
}

function countImages(content: unknown): number {
  if (!Array.isArray(content)) return 0;
  let count = 0;
  for (const block of content) {
    if (!isRecord(block)) continue;
    if (block.type === "image") count += 1;
    else if (block.type === "tool_result") count += countImages(block.content);
  }
  return count;
}

function parse(text: string): ParseResult {
  const sessions = new Map<string, SessionState>();
  const prompts: OpenItem[] = [];
  const toolNames = new Map<string, string>();
  let badLines = 0;
  let images = 0;
  let strayResponses = 0;
  let attachmentAnswers = 0;

  for (const line of text.split("\n")) {
    if (line.trim() === "") continue;
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      badLines += 1;
      continue;
    }
    if (!isRecord(record) || typeof record.type !== "string") {
      badLines += 1;
      continue;
    }
    if (record.type !== "user" && record.type !== "assistant") continue;
    // Sidechain lines are a subagent's own conversation, not the user's.
    if (record.isSidechain === true) continue;
    const message = record.message;
    if (!isRecord(message)) continue;
    const content = message.content;
    images += countImages(content);

    const sessionId = str(record.sessionId) ?? DEFAULT_SESSION;
    let session = sessions.get(sessionId);
    if (!session) {
      session = { conversation: { id: sessionId }, afterAttachment: false, strayCounted: false };
      sessions.set(sessionId, session);
    }
    const item = session.open;

    if (record.type === "assistant") {
      // Claude Code writes API errors and "No response requested." itself; the model did not.
      if (message.model === SYNTHETIC_MODEL || record.isApiErrorMessage === true) continue;
      const model = str(message.model);
      if (model !== undefined) session.conversation.model ??= model;
      const blocks = typeof content === "string" ? [{ type: "text", text: content }] : content;
      if (!Array.isArray(blocks)) continue;
      if (!item) {
        // One answer is often spread over several lines: it is counted once.
        const hasText = blocks.some((b) => isRecord(b) && b.type === "text" && (str(b.text) ?? "").trim() !== "");
        if (hasText && !session.strayCounted) {
          session.strayCounted = true;
          if (session.afterAttachment) attachmentAnswers += 1;
          else strayResponses += 1;
        }
        continue;
      }
      if (model !== undefined) item.model ??= model;
      for (const block of blocks) {
        if (!isRecord(block)) continue;
        if (block.type === "text") {
          const blockText = str(block.text);
          if (blockText !== undefined && blockText.trim() !== "") item.responseParts.push(blockText);
        } else if (block.type === "tool_use") {
          const name = str(block.name) ?? "";
          const id = str(block.id);
          if (id !== undefined) toolNames.set(id, name);
          item.tools.push(toolEvent("call", name, JSON.stringify(block.input ?? {})));
        }
      }
      continue;
    }

    // A user line: its tool results belong to the open item; a prompt opens the next one.
    if (Array.isArray(content)) {
      for (const block of content) {
        if (!isRecord(block) || block.type !== "tool_result") continue;
        const name = toolNames.get(str(block.tool_use_id) ?? "") ?? "";
        item?.tools.push(toolEvent("result", name, toolResultText(block.content)));
      }
    }
    if (record.isMeta === true || record.isCompactSummary === true) continue;
    const command = commandPrompt(content);
    const prompt = command ?? promptText(content);
    if (prompt === undefined) {
      // An image sent alone after an answer is a new turn with no words to review. Sent
      // before any answer, it belongs to the prompt still waiting for one.
      if (isImageOnly(content) && (!item || item.responseParts.length > 0)) {
        session.open = undefined;
        session.afterAttachment = true;
        session.strayCounted = false;
      }
      continue;
    }
    const timestamp = str(record.timestamp);
    session.open = {
      prompt,
      conversationId: sessionId,
      ...(timestamp !== undefined ? { timestamp } : {}),
      responseParts: [],
      tools: [],
      ...(command !== undefined ? { command: true } : {}),
    };
    session.afterAttachment = false;
    session.strayCounted = false;
    prompts.push(session.open);
  }

  const items: ItemDraft[] = [];
  const turns = new Map<string, number>();
  // A prompt with no written answer before the next prompt is part of what the next answer
  // replies to: its words and its tool calls go into that item instead of being dropped.
  const unanswered = new Map<string, { prompt: string; tools: ToolEvent[] }>();
  let skipped = 0;
  for (const open of prompts) {
    const { conversationId, timestamp, model, responseParts, command } = open;
    const response = responseParts.join("\n\n").trim();
    const before = command === true ? undefined : unanswered.get(conversationId);
    if (command === true && unanswered.has(conversationId)) {
      // A slash command is not a continuation of the words before it.
      skipped += 1;
      unanswered.delete(conversationId);
    }
    const prompt = before ? `${before.prompt}\n\n${open.prompt}` : open.prompt;
    const tools = before ? [...before.tools, ...open.tools] : open.tools;
    if (response === "") {
      if (command !== true) unanswered.set(conversationId, { prompt, tools });
      continue;
    }
    unanswered.delete(conversationId);
    const turn = turns.get(conversationId) ?? 0;
    turns.set(conversationId, turn + 1);
    items.push({
      prompt,
      response,
      conversationId,
      turn,
      ...(tools.length > 0 ? { tools } : {}),
      ...(timestamp !== undefined ? { timestamp } : {}),
      ...(model !== undefined ? { model } : {}),
    });
  }

  skipped += unanswered.size;

  const warnings: ParseWarning[] = [];
  if (badLines > 0) warnings.push(unreadableRecordWarning(badLines));
  if (skipped > 0) warnings.push(promptWithoutResponseWarning(skipped));
  if (images > 0) warnings.push(unsupportedContentWarning(images));
  if (attachmentAnswers > 0) warnings.push(attachmentAnswerWarning(attachmentAnswers));
  if (strayResponses > 0) warnings.push(responseWithoutPromptWarning(strayResponses));

  const conversations = [...sessions.values()]
    .map((s) => s.conversation)
    .filter((c) => turns.has(c.id));
  return { format: "claude-code-jsonl", conversations, items, warnings };
}

/**
 * Reads complete lines from the head only. A session may open with a run of summary or
 * snapshot lines before the first message, so it reads on until it meets one.
 */
function detect(text: string): number {
  if (!text.trimStart().startsWith("{")) return 0;
  let start = 0;
  let examined = 0;
  let bad = 0;
  let sessionField = false;
  while (examined < DETECT_MAX_LINES && start < Math.min(text.length, DETECT_MAX_CHARS)) {
    const newline = text.indexOf("\n", start);
    const end = newline === -1 ? text.length : newline;
    if (end - start > DETECT_MAX_CHARS) break;
    const line = text.slice(start, end).trim();
    start = end + 1;
    if (line === "") continue;
    examined += 1;
    let record: unknown;
    try {
      record = JSON.parse(line);
    } catch {
      record = undefined;
    }
    if (!isRecord(record) || typeof record.type !== "string") {
      bad += 1;
      if (examined === 1 || bad > 1) return 0;
      continue;
    }
    const hasSessionField = "sessionId" in record || "uuid" in record || "parentUuid" in record;
    sessionField ||= hasSessionField;
    if (hasSessionField && isRecord(record.message) && typeof record.message.role === "string") {
      return 0.95;
    }
  }
  return sessionField ? 0.5 : 0;
}

export const claudeCodeParser: Parser = {
  format: "claude-code-jsonl",
  label: "Claude Code session (JSONL)",
  detect: (text) => detect(text),
  parse: (text) => parse(text),
};
