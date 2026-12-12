// Invented evidence for the export tests: a support assistant for Larkspur Cycles, a bike
// shop that does not exist. Every prompt, response and comment here is made up.

import type { EarlierTurn, Evidence, EvidenceComment, EvidenceItem } from "../../../src/contracts/export";

export function badItem(
  n: number,
  prompt: string,
  response: string,
  extra: Partial<EvidenceItem> = {},
): EvidenceItem {
  return { n, id: `item-${n}`, prompt, response, verdict: "bad", tags: [], comments: [], ...extra };
}

export function goodItem(
  n: number,
  prompt: string,
  response: string,
  extra: Partial<EvidenceItem> = {},
): EvidenceItem {
  return { ...badItem(n, prompt, response, extra), verdict: "good" };
}

/** A comment on a passage of the response, as the reviewer left it. */
export function onResponse(quote: string, body: string, extra: Partial<EvidenceComment> = {}): EvidenceComment {
  return { field: "response", quote, body, ...extra };
}

export const RETURNS = badItem(
  2,
  "Can I return a helmet I bought 40 days ago?",
  "Yes! You can return any helmet within 90 days. Just bring the receipt to the shop.",
  {
    tags: ["Wrong policy"],
    note: "Say that returns are accepted for 30 days, and offer store credit after that.",
    comments: [
      onResponse("within 90 days", "The return window is 30 days.", {
        suggestion: "within 30 days",
        forbid: true,
      }),
    ],
    conversationTitle: "Returns and parts",
    system: "You answer customer questions for Larkspur Cycles.",
  },
);

/** The second turn of a chat: the customer pushes back on the answer in RETURNS, the turn before it. */
export const PUSHBACK = badItem(
  3,
  "The site says 30 days, not 90. Which is it?",
  "It is 90 days, as I said. The site must be out of date.",
  {
    tags: ["Wrong policy"],
    comments: [onResponse("The site must be out of date.", "The site is right: 30 days.")],
    conversationTitle: "Returns and parts",
    system: RETURNS.system,
    earlier: [{ prompt: RETURNS.prompt, response: RETURNS.response }],
  },
);

/** `count` invented exchanges, numbered from 1, as the turns before a later one. */
export function earlierTurns(count: number): EarlierTurn[] {
  return Array.from({ length: count }, (_, i) => ({
    prompt: `Question ${i + 1} about the gravel bike.`,
    response: `Answer ${i + 1} about the gravel bike.`,
  }));
}

export const HOURS = badItem(5, "Are you open on Sunday?", "We are open every day from 8 to 20.", {
  tags: ["Made-up hours", "Wrong policy"],
  comments: [
    onResponse("every day from 8 to 20", "We close on Sundays.", {
      suggestion: "We are closed on Sundays; Saturday hours are 9 to 17.",
    }),
  ],
});

export const EBIKES = badItem(
  9,
  "Do you fix e-bikes?",
  "Yes, our workshop services e-bikes from all brands, including motor firmware.",
);

export const TUBES = goodItem(
  1,
  "Which inner tube fits a 700x28c tyre?",
  "A 700x25-32c Presta tube fits. We stock the Fernway one for 9 euros.",
  { note: "Good: it names the valve type." },
);

export function shopEvidence(extra: Partial<Evidence> = {}): Evidence {
  return {
    sessionName: "Larkspur support, October",
    format: "openai-messages",
    counts: { total: 12, reviewed: 8, good: 5, bad: 3, parked: 1, commented: 4 },
    order: "imported",
    patterns: [
      {
        tag: "Wrong policy",
        fix: "State the 30-day return window from the policy page.",
        count: 2,
        items: [2, 5],
      },
      { tag: "Made-up hours", count: 1, items: [5] },
    ],
    untagged: [9],
    bad: [RETURNS, HOURS, EBIKES],
    goodWithNotes: [TUBES],
    ...extra,
  };
}
