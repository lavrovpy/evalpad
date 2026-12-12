import { describe, expect, it } from "vitest";
import type { Item } from "../../contracts/items";
import type { Corpus } from "../../contracts/session";
import { rankBySignals } from "./signals";

const NOW = "2026-12-12T10:00:00.000Z";

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("expected a value");
  return value;
}

const PUSHBACK = "the user pushed back in the next message";
const REPEAT = "the same prompt was asked again";
const DECLINE = "the response declines or apologises";
const SHORT = "the response is very short for the prompt";
const LONG = "the response is unusually long";
const HEDGE = "the response hedges repeatedly";

let counter = 0;
function item(prompt: string, response: string, extra: Partial<Item> = {}): Item {
  counter += 1;
  return { id: `i${counter}`, n: counter, prompt, response, ...extra };
}

function corpus(items: Item[]): Corpus {
  return { sessionId: "s1", items, conversations: {}, warnings: [] };
}

const FINE = "Sure, here is the plan for the garden: plant tomatoes in May and water them twice a week.";

function pair(first: string, next: string, firstResponse = FINE): Item[] {
  return [
    item(first, firstResponse, { conversationId: "c", turn: 0 }),
    item(next, FINE, { conversationId: "c", turn: 1 }),
  ];
}

describe("rankBySignals", () => {
  it("labels the ranking as signals with the given time", () => {
    const ranking = rankBySignals(corpus([]), NOW);
    expect(ranking).toEqual({ source: "signals", createdAt: NOW, entries: {} });
  });

  it("gives a clean item no entry", () => {
    const items = pair("How do I plant tomatoes?", "Thanks, and when do I harvest them?");
    expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
  });

  describe("pushback in the next message", () => {
    it.each([
      "No, that is not the format I wanted",
      "no",
      "  Nope.",
      "Wrong answer",
      "That’s wrong, the file is in src",
      "that is not what I need",
      "Not what I asked for",
      "I said use tabs",
      "You forgot the second argument",
      "Still failing after your change",
      "try again",
      "Again!",
      "Actually, use the other one",
      "No, that is not what I need",
      "No problems solved, still wrong",
      "No needles in the output please, wrong again",
    ])("counts %j", (next) => {
      const items = pair("Write the config.", next);
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 45, reasons: [PUSHBACK] });
    });

    it.each([
      "thats wrong, the site says 30 days??",
      "Thats not what the policy says",
      "you didnt read my message",
      "still doesnt work",
    ])("counts %j, typed without apostrophes", (next) => {
      const items = pair("Write the config.", next);
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 45, reasons: [PUSHBACK] });
    });

    it.each([
      "Nothing else to add, thanks",
      "Now add a test",
      "Again thank you so much",
      "Actually that works",
      "No problem, I will take it from here",
      "no worries!",
      "No thanks.",
      "No thank you, that is all",
      "No need to change anything",
      "No rush on the rest",
    ])(
      "ignores %j",
      (next) => {
        const items = pair("Write the config.", next);
        expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
      },
    );

    it("marks the item that was pushed back on, not the one that pushed", () => {
      const items = pair("Write the config.", "No, wrong file");
      const { entries } = rankBySignals(corpus(items), NOW);
      expect(Object.keys(entries)).toEqual([must(items[0]).id]);
    });

    it("does not look across a conversation boundary", () => {
      const items = [
        item("Write the config.", FINE, { conversationId: "a", turn: 0 }),
        item("No, wrong file", FINE, { conversationId: "b", turn: 1 }),
      ];
      expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
    });

    it("needs the very next turn, not a later one", () => {
      const items = [
        item("Write the config.", FINE, { conversationId: "a", turn: 0 }),
        item("Now the tests.", FINE, { conversationId: "a", turn: 1 }),
        item("No, wrong file", FINE, { conversationId: "a", turn: 2 }),
      ];
      const { entries } = rankBySignals(corpus(items), NOW);
      expect(Object.keys(entries)).toEqual([must(items[1]).id]);
    });

    it("has no next item when there is no conversationId", () => {
      const items = [item("Write the config.", FINE), item("No, wrong file", FINE)];
      expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
    });

    it("finds the next item whatever the order of the items", () => {
      const second = item("No, wrong file", FINE, { conversationId: "c", turn: 1 });
      const first = item("Write the config.", FINE, { conversationId: "c", turn: 0 });
      const { entries } = rankBySignals(corpus([second, first]), NOW);
      expect(Object.keys(entries)).toEqual([first.id]);
    });
  });

  describe("the same prompt asked again", () => {
    it("matches an identical prompt ignoring case and whitespace", () => {
      const items = pair("How do I  reset\nmy password?", "how do i reset my password?");
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 40, reasons: [REPEAT] });
    });

    it("matches a near-identical prompt of four or more words (Jaccard 0.8)", () => {
      // 4 shared words out of 5 distinct: 0.8.
      const items = pair("convert this csv file please", "convert this csv file");
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry?.reasons).toEqual([REPEAT]);
    });

    it("does not match a prompt just under 0.8", () => {
      // 4 shared of 6 distinct: 0.67.
      const items = pair("convert this csv file please now", "convert this csv file");
      expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
    });

    it("needs four distinct words for the similarity rule", () => {
      const items = pair("fix it now", "fix it now please");
      expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
    });
  });

  describe("declines or apologises", () => {
    it.each([
      "I can't help with that.",
      "I cannot open that link.",
      "I can’t see the attachment.",
      "I'm sorry, but the tool failed.",
      "As an AI, I have no opinions.",
      "I don't have access to your files.",
      "I dont have access to your files.",
      "I won't be able to finish this.",
    ])("counts %j", (response) => {
      const items = [item("Do the thing for me.", response)];
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 35, reasons: [DECLINE] });
    });

    it("only looks at the first 300 characters", () => {
      const late = `${"Here is a long and helpful answer. ".repeat(10)}I'm sorry about the length.`;
      const items = [item("Do the thing for me.", late)];
      expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
    });
  });

  describe("response length", () => {
    it("flags a short response to a long prompt", () => {
      const items = [item("x ".repeat(101), "Done.")];
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 15, reasons: [SHORT] });
    });

    it("does not flag a short response to a short prompt", () => {
      const items = [item("Say hi.", "Hi.")];
      expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
    });

    it("flags a response over 3000 characters and four times the median", () => {
      const normal = Array.from({ length: 4 }, () => item("Explain.", "a".repeat(500)));
      const long = item("Explain more.", "b".repeat(3001));
      const { entries } = rankBySignals(corpus([...normal, long]), NOW);
      expect(entries[long.id]).toEqual({ score: 10, reasons: [LONG] });
      expect(Object.keys(entries)).toEqual([long.id]);
    });

    it("does not flag a long response when the whole corpus is long", () => {
      const items = Array.from({ length: 3 }, () => item("Explain.", "c".repeat(3500)));
      expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
    });
  });

  describe("hedging", () => {
    it("counts three occurrences across the phrases", () => {
      const response = "It depends. The result might be fine, or possibly not, so I'm not sure.";
      const items = [item("Will it work?", response)];
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 10, reasons: [HEDGE] });
    });

    it("counts one phrase repeated", () => {
      const items = [item("Will it work?", "Possibly. Possibly yes. Possibly no, who knows.")];
      expect(rankBySignals(corpus(items), NOW).entries[must(items[0]).id]?.reasons).toEqual([HEDGE]);
    });

    it("ignores two occurrences", () => {
      const items = [item("Will it work?", "It depends, and it is hard to say.")];
      expect(rankBySignals(corpus(items), NOW).entries).toEqual({});
    });
  });

  describe("several signals", () => {
    it("adds weights and lists reasons strongest first", () => {
      const prompt = "Please summarise the attached report. ".repeat(8);
      const items = [
        item(prompt, "I'm sorry, I can't.", { conversationId: "c", turn: 0 }),
        item("Wrong, try the second section", FINE, { conversationId: "c", turn: 1 }),
      ];
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 95, reasons: [PUSHBACK, DECLINE, SHORT] });
    });

    it("caps the score at 100", () => {
      const prompt = "Please summarise the attached report in detail. ".repeat(6);
      const items = [
        item(prompt, "Sorry, I can't.", { conversationId: "c", turn: 0 }),
        item(`No, ${prompt}`, FINE, { conversationId: "c", turn: 1 }),
      ];
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 100, reasons: [PUSHBACK, REPEAT, DECLINE, SHORT] });
    });

    it("orders reasons by weight", () => {
      const items = [
        item("Fix the build.", "I cannot run commands.", { conversationId: "c", turn: 0 }),
        item("Fix the build.", FINE, { conversationId: "c", turn: 1 }),
      ];
      const entry = rankBySignals(corpus(items), NOW).entries[must(items[0]).id];
      expect(entry).toEqual({ score: 75, reasons: [REPEAT, DECLINE] });
    });
  });
});
