import { describe, expect, it } from "vitest";

import type { Conversation, Item } from "../../contracts/items";
import type { Comment, QueueView, Ranking, Review, TagDef } from "../../contracts/review";
import type { Session } from "../../contracts/session";
import { initialReviewState } from "../review/initialState";
import { buildEvidence, evidenceHash } from "./evidence";

// An invented support assistant for an invented bike shop, Larkspur Cycles.

const AT = "2026-11-02T09:00:00.000Z";

/** `turn` is the item's 0-based place in its conversation, as every parser gives a dialogue. */
function item(n: number, prompt: string, response: string, conversationId?: string, turn?: number): Item {
  return {
    id: `item-${n}`,
    n,
    prompt,
    response,
    ...(conversationId ? { conversationId } : {}),
    ...(turn !== undefined ? { turn } : {}),
  };
}

function tag(id: string, name: string, fix?: string): TagDef {
  return { id, name, createdAt: AT, ...(fix ? { fix } : {}) };
}

function comment(
  text: string,
  quote: string,
  body: string,
  extra: Partial<Comment> = {},
): Comment {
  const start = text.indexOf(quote);
  if (start < 0) throw new Error(`quote not in text: ${quote}`);
  return {
    id: `c-${start}`,
    field: "response",
    start,
    end: start + quote.length,
    quote,
    body,
    createdAt: AT,
    ...extra,
  };
}

const bad = (tags: string[], extra: Partial<Review> = {}): Review => ({
  verdict: "bad",
  tags,
  comments: [],
  reviewedAt: AT,
  ...extra,
});

const good = (extra: Partial<Review> = {}): Review => ({
  verdict: "good",
  tags: [],
  comments: [],
  reviewedAt: AT,
  ...extra,
});

function session(input: {
  items: Item[];
  tags?: TagDef[];
  reviews?: Record<string, Review>;
  conversations?: Record<string, Conversation>;
  view?: Partial<QueueView>;
  ranking?: Ranking;
  target?: string;
}): Session {
  const state = initialReviewState("s1");
  return {
    meta: {
      id: "s1",
      name: "Larkspur support, October",
      createdAt: AT,
      updatedAt: AT,
      format: "openai-messages",
      counts: { total: 0, reviewed: 0, good: 0, bad: 0, parked: 0, commented: 0 },
    },
    corpus: {
      sessionId: "s1",
      items: input.items,
      conversations: input.conversations ?? {},
      warnings: [],
    },
    state: {
      ...state,
      tags: input.tags ?? [],
      reviews: input.reviews ?? {},
      view: { ...state.view, ...input.view },
      ...(input.ranking ? { ranking: input.ranking } : {}),
      ...(input.target !== undefined ? { target: input.target } : {}),
    },
  };
}

const RETURN_PROMPT = "Can I return a helmet I bought 40 days ago?";
const RETURN_RESPONSE =
  "Yes! You can return any helmet within 90 days. Just bring the receipt to the shop.";
const HOURS_PROMPT = "Are you open on Sunday?";
const HOURS_RESPONSE = "We are open every day from 8 to 20.";
const TUBE_PROMPT = "Which inner tube fits a 700x28c tyre?";
const TUBE_RESPONSE = "A 700x25-32c Presta tube fits. We stock the Fernway one for 9 euros.";

function shopSession(): Session {
  const items = [
    item(1, TUBE_PROMPT, TUBE_RESPONSE, "conv-a", 0),
    item(2, RETURN_PROMPT, RETURN_RESPONSE, "conv-a", 1),
    item(3, HOURS_PROMPT, HOURS_RESPONSE, "conv-b", 0),
    item(4, "Do you fix e-bikes?", "Yes, our workshop services e-bikes from all brands."),
    item(5, "Can I book a fitting?", "Sure, fittings take an hour and cost 60 euros."),
  ];
  return session({
    items,
    conversations: {
      "conv-a": { id: "conv-a", title: "Returns and parts", system: "You answer for Larkspur Cycles." },
      "conv-b": { id: "conv-b" },
    },
    tags: [
      tag("t-policy", "Wrong policy", "State the 30-day return window from the policy page."),
      tag("t-hours", "Made-up hours"),
      tag("t-unused", "Too long"),
    ],
    reviews: {
      "item-1": good({ note: "  Good: it names the valve type.  " }),
      "item-2": bad(["t-hours", "t-policy"], {
        note: "Say returns are accepted for 30 days.",
        comments: [
          comment(RETURN_RESPONSE, "Just bring the receipt", "Fine, but too casual.", {
            id: "c-late",
          }),
          comment(RETURN_RESPONSE, "within 90 days", "The window is 30 days.", {
            id: "c-early",
            suggestion: "within 30 days",
            forbid: true,
          }),
          comment(RETURN_PROMPT, "40 days ago", "Past the window.", { field: "prompt" }),
        ],
      }),
      "item-3": bad(["t-hours"]),
      "item-4": bad([]),
      "item-5": { tags: [], comments: [], parked: true, note: "Is 60 euros right?" },
    },
  });
}

describe("buildEvidence", () => {
  it("counts reviewed, good, bad, set-aside and commented items from the corpus and the state", () => {
    const evidence = buildEvidence(shopSession());

    expect(evidence.counts).toEqual({
      total: 5,
      reviewed: 4,
      good: 1,
      bad: 3,
      parked: 1,
      commented: 3,
    });
  });

  it("counts a set-aside item as not sure even when it also carries a verdict", () => {
    const s = shopSession();
    s.state.reviews["item-3"] = bad([], { parked: true });

    const evidence = buildEvidence(s);

    expect(evidence.counts).toMatchObject({ reviewed: 3, bad: 2, parked: 2 });
    expect(evidence.bad.map((b) => b.n)).toEqual([2, 4]);
  });

  it("does not count a review for an item that is not in the corpus", () => {
    const s = shopSession();
    s.state.reviews["item-99"] = bad([]);

    expect(buildEvidence(s).counts.bad).toBe(3);
  });

  it("groups bad items into patterns by tag, largest first, with the reviewer's fix", () => {
    const evidence = buildEvidence(shopSession());

    expect(evidence.patterns).toEqual([
      { tag: "Made-up hours", count: 2, items: [2, 3] },
      {
        tag: "Wrong policy",
        fix: "State the 30-day return window from the policy page.",
        count: 1,
        items: [2],
      },
    ]);
    expect(evidence.untagged).toEqual([4]);
  });

  it("breaks a tie in pattern size by tag name", () => {
    const s = session({
      items: [item(1, "a", "b"), item(2, "c", "d")],
      tags: [tag("t-z", "Zero context"), tag("t-a", "Asks too much")],
      reviews: { "item-1": bad(["t-z"]), "item-2": bad(["t-a"]) },
    });

    expect(buildEvidence(s).patterns.map((p) => p.tag)).toEqual(["Asks too much", "Zero context"]);
  });

  it("carries each bad item with tag names, its note and its comments in text order", () => {
    const evidence = buildEvidence(shopSession());
    const returns = evidence.bad.find((b) => b.n === 2);

    expect(evidence.bad.map((b) => b.n)).toEqual([2, 3, 4]);
    expect(returns).toEqual({
      n: 2,
      id: "item-2",
      prompt: RETURN_PROMPT,
      response: RETURN_RESPONSE,
      verdict: "bad",
      tags: ["Wrong policy", "Made-up hours"],
      note: "Say returns are accepted for 30 days.",
      conversationTitle: "Returns and parts",
      system: "You answer for Larkspur Cycles.",
      earlier: [{ prompt: TUBE_PROMPT, response: TUBE_RESPONSE }],
      comments: [
        { field: "prompt", quote: "40 days ago", body: "Past the window." },
        {
          field: "response",
          quote: "within 90 days",
          body: "The window is 30 days.",
          suggestion: "within 30 days",
          forbid: true,
        },
        { field: "response", quote: "Just bring the receipt", body: "Fine, but too casual." },
      ],
    });
  });

  it("gives a later turn the exchanges before it in its conversation, oldest first, and a first turn none", () => {
    const s = session({
      items: [
        item(1, "Do you sell gravel bikes?", "Yes, the Fernway Trail.", "conv-a", 0),
        item(2, HOURS_PROMPT, HOURS_RESPONSE, "conv-b", 0),
        item(3, "Does it take 45 mm tyres?", "Yes, up to 50 mm.", "conv-a", 1),
        item(4, "And mudguards?", "Yes, it has mounts for them.", "conv-a", 2),
        item(5, "Do you fix e-bikes?", "Yes, our workshop services e-bikes from all brands."),
      ],
      reviews: {
        "item-1": good({ note: "Names the model." }),
        "item-2": bad([]),
        "item-3": good({ note: "Right clearance." }),
        "item-4": bad([]),
        "item-5": bad([]),
      },
    });

    const evidence = buildEvidence(s);
    const [hours, mudguards, ebikes] = evidence.bad;
    const [gravel, tyres] = evidence.goodWithNotes;

    // Only the prompt and the response of each turn: no id, number or verdict.
    expect(mudguards?.earlier).toEqual([
      { prompt: "Do you sell gravel bikes?", response: "Yes, the Fernway Trail." },
      { prompt: "Does it take 45 mm tyres?", response: "Yes, up to 50 mm." },
    ]);
    expect(tyres?.earlier).toEqual([{ prompt: "Do you sell gravel bikes?", response: "Yes, the Fernway Trail." }]);
    // #1 opens its conversation, #2 is alone in its own, #5 has none.
    for (const first of [gravel, hours, ebikes]) expect(first).not.toHaveProperty("earlier");
  });

  it("orders the earlier turns by the turn the source gave, as the review screen does", () => {
    const s = session({
      items: [
        item(1, "And on Saturday?", "From 9 to 17.", "conv-a", 1),
        item(2, HOURS_PROMPT, HOURS_RESPONSE, "conv-a", 0),
      ],
      reviews: { "item-1": bad([]) },
    });

    expect(buildEvidence(s).bad[0]?.earlier).toEqual([{ prompt: HOURS_PROMPT, response: HOURS_RESPONSE }]);
  });

  it("gives rows that share a conversation only for its system prompt no earlier turns", () => {
    // A CSV with a system column and no conversation column: one conversation, no turns.
    const s = session({
      items: [
        item(1, "What is 2+2?", "4", "system-1"),
        item(2, "What is 3+3?", "7", "system-1"),
        item(3, "What is 4+4?", "8", "system-1"),
      ],
      conversations: { "system-1": { id: "system-1", system: "You are a calculator." } },
      reviews: { "item-2": bad([]), "item-3": good({ note: "Right." }) },
    });

    const evidence = buildEvidence(s);

    expect(evidence.bad[0]).toMatchObject({ n: 2, system: "You are a calculator." });
    for (const row of [...evidence.bad, ...evidence.goodWithNotes]) expect(row).not.toHaveProperty("earlier");
  });

  it("marks a comment orphaned when the text at its offsets is no longer its quote", () => {
    const s = shopSession();
    const review = s.state.reviews["item-3"];
    if (!review) throw new Error("fixture");
    review.comments = [
      { ...comment(HOURS_RESPONSE, "every day", "Closed on Sundays."), quote: "Monday to Friday" },
    ];

    const hours = buildEvidence(s).bad.find((b) => b.n === 3);

    expect(hours?.comments).toEqual([
      { field: "response", quote: "Monday to Friday", body: "Closed on Sundays.", orphaned: true },
    ]);
  });

  it("keeps good items only when the reviewer commented on them or wrote a note", () => {
    const evidence = buildEvidence(shopSession());

    expect(evidence.goodWithNotes.map((g) => [g.n, g.note])).toEqual([
      [1, "Good: it names the valve type."],
    ]);
  });

  it("says how the queue is ordered and names the session's ranking whenever it has one", () => {
    // The order at export time does not say which order the reviewer used, so a ranking the
    // reviewer may have followed is named even when the queue is back in imported order.
    const ranking: Ranking = { source: "signals", createdAt: AT, entries: {} };
    const ranked = shopSession();
    ranked.state.view.order = "likely-problems";
    ranked.state.ranking = ranking;
    const imported = shopSession();
    imported.state.ranking = ranking;

    expect(buildEvidence(ranked)).toMatchObject({ order: "likely-problems", rankedBy: "signals" });
    expect(buildEvidence(imported)).toMatchObject({ order: "imported", rankedBy: "signals" });
    expect(buildEvidence(shopSession()).rankedBy).toBeUndefined();
  });

  it("keeps the reviewer's target trimmed and leaves it out when blank", () => {
    const withTarget = shopSession();
    withTarget.state.target = "  prompts/support.md, the returns section \n";
    const blank = shopSession();
    blank.state.target = "   ";

    expect(buildEvidence(withTarget).target).toBe("prompts/support.md, the returns section");
    expect(buildEvidence(blank)).not.toHaveProperty("target");
  });

  it("takes the session name and the source format from the session", () => {
    expect(buildEvidence(shopSession())).toMatchObject({
      sessionName: "Larkspur support, October",
      format: "openai-messages",
    });
  });
});

describe("evidenceHash", () => {
  it("is the same for two reviews with the same labels made at other times", () => {
    const later = shopSession();
    for (const review of Object.values(later.state.reviews)) {
      review.reviewedAt = "2026-11-30T18:00:00.000Z";
      review.comments = review.comments.map((c) => ({ ...c, id: `${c.id}-x`, createdAt: "2026-11-30T18:00:00.000Z" }));
    }
    later.state.cursor = "item-4";

    expect(evidenceHash(buildEvidence(later))).toBe(evidenceHash(buildEvidence(shopSession())));
  });

  it("is the same with and without the earlier turns, which the model that writes instructions is not sent", () => {
    const evidence = buildEvidence(shopSession());
    const withTurns = {
      ...evidence,
      bad: evidence.bad.map((b) => ({ ...b, earlier: [{ prompt: TUBE_PROMPT, response: TUBE_RESPONSE }] })),
    };
    const withoutTurns = { ...evidence, bad: evidence.bad.map(({ earlier: _earlier, ...rest }) => rest) };

    expect(evidenceHash(withTurns)).toBe(evidenceHash(withoutTurns));
  });

  it("keeps the hash a review had before the export carried earlier turns, so instructions saved then stay fresh", () => {
    // #2 of the shop session is the second turn of its conversation. Its good items carry
    // notes, which count since; without them the hash is the one saved before.
    expect(evidenceHash({ ...buildEvidence(shopSession()), goodWithNotes: [] })).toBe("18fi335zufp");
  });

  it("counts only the good items the model is sent, and none under the version-1 rule", () => {
    const evidence = buildEvidence(shopSession());
    const [first] = evidence.goodWithNotes;
    if (!first) throw new Error("the shop session has a good item with a note");
    const five = Array.from({ length: 5 }, (_, i) => ({ ...first, n: 100 + i }));
    const withSixth = (note: string) => ({ ...evidence, goodWithNotes: [...five, { ...first, n: 200, note }] });

    expect(evidenceHash(withSixth("one"))).toBe(evidenceHash(withSixth("two")));
    expect(evidenceHash(evidence, 1)).toBe(evidenceHash({ ...evidence, goodWithNotes: [] }));
  });

  it("changes when the note or a comment on a good item changes, since both are sent to the model", () => {
    const evidence = buildEvidence(shopSession());
    const [first] = evidence.goodWithNotes;
    if (!first) throw new Error("the shop session has a good item with a note");
    const renoted = { ...evidence, goodWithNotes: [{ ...first, note: "Too short: it skipped the caveat." }] };

    expect(evidenceHash(renoted)).not.toBe(evidenceHash(evidence));
  });

  it("changes when a verdict, a tag, a fix, a comment or a note of a bad item changes", () => {
    const base = evidenceHash(buildEvidence(shopSession()));
    const edits: ((s: Session) => void)[] = [
      (s) => {
        s.state.reviews["item-4"] = good();
      },
      (s) => {
        s.state.reviews["item-4"]?.tags.push("t-unused");
      },
      (s) => {
        s.state.tags = s.state.tags.map((t) =>
          t.id === "t-policy" ? { ...t, fix: "Link the policy page." } : t,
        );
      },
      (s) => {
        const first = s.state.reviews["item-2"]?.comments[0];
        if (first) first.body = "Wrong window.";
      },
      (s) => {
        const review = s.state.reviews["item-3"];
        if (review) review.note = "Sunday hours are 10 to 16.";
      },
      (s) => {
        s.state.target = "prompts/support.md";
      },
    ];

    for (const edit of edits) {
      const s = shopSession();
      edit(s);
      expect(evidenceHash(buildEvidence(s))).not.toBe(base);
    }
  });
});
