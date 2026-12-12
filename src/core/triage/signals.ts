// Keyless triage: cheap text signals that order the review queue. The score is never shown as
// a verdict, and the reasons stay hidden until the reviewer has answered.
//
// Every phrase list below is English only. A history in another language gets no
// pushback, decline or hedge signals; the length and repeat signals still work.

import type { Item } from "../../contracts/items";
import type { RankEntry, Ranking } from "../../contracts/review";
import type { Corpus } from "../../contracts/session";

const PUSHBACK_PHRASES = [
  "nope",
  "wrong",
  "incorrect",
  "that's wrong",
  "that's not",
  "that is wrong",
  "that is not",
  "this is wrong",
  "this is not",
  "not what i",
  "i said",
  "i meant",
  "i asked",
  "you didn't",
  "you did not",
  "you missed",
  "you forgot",
  "you ignored",
  "still not",
  "still wrong",
  "still doesn't",
  "still broken",
  "still failing",
  "try again",
];

const DECLINE_PHRASES = [
  "i can't",
  "i cannot",
  "i'm unable",
  "i am unable",
  "i'm not able",
  "i am not able",
  "i'm sorry",
  "i am sorry",
  "i apologize",
  "i apologise",
  "as an ai",
  "i don't have access",
  "i do not have access",
  "i won't be able",
];

const HEDGE_PHRASES = [
  "it depends",
  "i'm not sure",
  "i am not sure",
  "may or may not",
  "cannot guarantee",
  "can't guarantee",
  "might be",
  "possibly",
  "it's possible that",
  "hard to say",
];

const DECLINE_WINDOW = 300;
const HEDGE_MIN_COUNT = 3;
const SHORT_RESPONSE_MAX = 40;
const SHORT_RESPONSE_PROMPT_MIN = 200;
const LONG_RESPONSE_MIN = 3000;
const LONG_RESPONSE_MEDIAN_FACTOR = 4;
const SIMILARITY_MIN = 0.8;
const SIMILARITY_MIN_WORDS = 4;
const SCORE_CAP = 100;

const REASONS = {
  pushback: "the user pushed back in the next message",
  repeat: "the same prompt was asked again",
  decline: "the response declines or apologises",
  short: "the response is very short for the prompt",
  long: "the response is unusually long",
  hedge: "the response hedges repeatedly",
} as const;

const WEIGHTS = { pushback: 45, repeat: 40, decline: 35, short: 15, long: 10, hedge: 10 } as const;

function escapeRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// "no" and "again" are common words, so they only count when punctuation or the end follows.
const PUSHBACK_START = new RegExp(
  `^(?:no(?!\\s+(?:problem|worries|thanks|thank you|need|rush)(?![\\p{L}\\p{N}]))(?:[,.! ]|$)|again(?:[,.!?;:]|$)|actually,|(?:${PUSHBACK_PHRASES.map(escapeRegex).join("|")})(?![\\p{L}\\p{N}]))`,
  "u",
);

// People often type contractions without the apostrophe. Only forms that are not English
// words on their own are listed, so restoring one never changes a word that was meant:
// "cant", "wont" and "its" are words and stay out.
const APOSTROPHE_FREE_FORMS: Record<string, string> = {
  thats: "that's",
  didnt: "didn't",
  doesnt: "doesn't",
  dont: "don't",
  isnt: "isn't",
  wasnt: "wasn't",
};

const APOSTROPHE_FREE_WORD = new RegExp(
  `(?<![\\p{L}\\p{N}'])(?:${Object.keys(APOSTROPHE_FREE_FORMS).join("|")})(?![\\p{L}\\p{N}'])`,
  "gu",
);

// Curly apostrophes are folded so "I can’t" and "I can't" are one phrase, and so is "thats".
function fold(text: string): string {
  return text
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(APOSTROPHE_FREE_WORD, (word) => APOSTROPHE_FREE_FORMS[word] ?? word);
}

function collapse(text: string): string {
  return fold(text).replace(/\s+/g, " ").trim();
}

function wordSet(text: string): Set<string> {
  return new Set(collapse(text).match(/[\p{L}\p{N}']+/gu) ?? []);
}

function jaccard(a: Set<string>, b: Set<string>): number {
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  return shared / (a.size + b.size - shared);
}

function isRepeat(prompt: string, next: string): boolean {
  const a = collapse(prompt);
  if (a !== "" && a === collapse(next)) return true;
  const wordsA = wordSet(prompt);
  const wordsB = wordSet(next);
  if (wordsA.size < SIMILARITY_MIN_WORDS || wordsB.size < SIMILARITY_MIN_WORDS) return false;
  return jaccard(wordsA, wordsB) >= SIMILARITY_MIN;
}

function countOccurrences(text: string, phrase: string): number {
  let count = 0;
  for (let at = text.indexOf(phrase); at !== -1; at = text.indexOf(phrase, at + phrase.length)) count += 1;
  return count;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((x, y) => x - y);
  const mid = sorted.length >> 1;
  const upper = sorted[mid] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[mid - 1] ?? 0) + upper) / 2;
}

/** By item id: the item with the same conversationId and turn + 1. Items without both have none. */
export function nextInConversation(items: Item[]): Map<string, Item> {
  const byPosition = new Map<string, Item>();
  for (const item of items) {
    if (item.conversationId !== undefined && item.turn !== undefined) {
      byPosition.set(`${item.conversationId}\u0000${item.turn}`, item);
    }
  }
  const next = new Map<string, Item>();
  for (const item of items) {
    if (item.conversationId === undefined || item.turn === undefined) continue;
    const following = byPosition.get(`${item.conversationId}\u0000${item.turn + 1}`);
    if (following) next.set(item.id, following);
  }
  return next;
}

export function rankBySignals(corpus: Corpus, now: string): Ranking {
  const next = nextInConversation(corpus.items);
  const medianLength = median(corpus.items.map((item) => item.response.length));
  const entries: Record<string, RankEntry> = {};

  for (const item of corpus.items) {
    const hits: (keyof typeof WEIGHTS)[] = [];
    const following = next.get(item.id);
    if (following && PUSHBACK_START.test(fold(following.prompt.trim()))) hits.push("pushback");
    if (following && isRepeat(item.prompt, following.prompt)) hits.push("repeat");

    const response = fold(item.response);
    if (DECLINE_PHRASES.some((phrase) => response.slice(0, DECLINE_WINDOW).includes(phrase))) hits.push("decline");
    if (item.response.length < SHORT_RESPONSE_MAX && item.prompt.length > SHORT_RESPONSE_PROMPT_MIN) {
      hits.push("short");
    }
    if (item.response.length > LONG_RESPONSE_MIN && item.response.length > LONG_RESPONSE_MEDIAN_FACTOR * medianLength) {
      hits.push("long");
    }
    const hedges = HEDGE_PHRASES.reduce((sum, phrase) => sum + countOccurrences(response, phrase), 0);
    if (hedges >= HEDGE_MIN_COUNT) hits.push("hedge");

    if (hits.length === 0) continue;
    // Array.prototype.sort is stable, so equal weights keep the order above.
    hits.sort((x, y) => WEIGHTS[y] - WEIGHTS[x]);
    const score = Math.min(SCORE_CAP, hits.reduce((sum, hit) => sum + WEIGHTS[hit], 0));
    entries[item.id] = { score, reasons: hits.map((hit) => REASONS[hit]) };
  }

  return { source: "signals", createdAt: now, entries };
}
