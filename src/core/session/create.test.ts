import { describe, expect, it } from "vitest";
import type { ParseResult } from "../../contracts/items";
import { createSession, parseTagList, suggestName } from "./create";

const result: ParseResult = {
  format: "openai-messages",
  conversations: [{ id: "c1", title: "Refund policy" }, { id: "c2" }],
  items: [
    { prompt: "Can I get a refund?", response: "Within 30 days.", conversationId: "c1" },
    { prompt: "And after 30 days?", response: "Store credit only.", conversationId: "c1" },
  ],
  warnings: [{ code: "bad-record", message: "Skipped 2 records.", count: 2 }],
};

const base = { id: "s1", name: "Support chats", now: "2026-12-01T10:00:00.000Z", result };

describe("createSession", () => {
  it("builds the meta row with zero counts", () => {
    const { meta } = createSession(base);
    expect(meta).toEqual({
      id: "s1",
      name: "Support chats",
      createdAt: base.now,
      updatedAt: base.now,
      format: "openai-messages",
      counts: { total: 2, reviewed: 0, good: 0, bad: 0, parked: 0, commented: 0 },
    });
    expect(meta).not.toHaveProperty("markedBy");
    expect(meta).not.toHaveProperty("sample");
  });

  it("records markedBy and sample when given", () => {
    const { meta } = createSession({ ...base, markedBy: "claude-sonnet-5-5", sample: true });
    expect(meta.markedBy).toBe("claude-sonnet-5-5");
    expect(meta.sample).toBe(true);
  });

  it("builds the corpus with ids, conversations by id and warnings", () => {
    const { corpus } = createSession(base);
    expect(corpus.sessionId).toBe("s1");
    expect(corpus.items.map((i) => i.n)).toEqual([1, 2]);
    expect(corpus.items[0]?.id).toBeTruthy();
    expect(Object.keys(corpus.conversations)).toEqual(["c1", "c2"]);
    expect(corpus.conversations["c1"]?.title).toBe("Refund policy");
    expect(corpus.warnings).toEqual(result.warnings);
  });

  it("starts the review at the first item", () => {
    const session = createSession(base);
    expect(session.state.sessionId).toBe("s1");
    expect(session.state.cursor).toBe(session.corpus.items[0]?.id);
    expect(session.state.reviews).toEqual({});
  });

  it("leaves the cursor unset for an empty result", () => {
    const session = createSession({ ...base, result: { ...result, items: [] } });
    expect(session.state).not.toHaveProperty("cursor");
    expect(session.meta.counts.total).toBe(0);
  });
});

describe("suggestName", () => {
  it("uses the file name without its extension", () => {
    expect(suggestName(result, "support-march.export.json")).toBe("support-march.export");
    expect(suggestName(result, "notes")).toBe("notes");
  });

  it("uses the only conversation title when there is no file name", () => {
    const one: ParseResult = { ...result, conversations: [{ id: "c1", title: "Refund policy" }] };
    expect(suggestName(one)).toBe("Refund policy");
  });

  it("falls back when titles are ambiguous or missing", () => {
    const two: ParseResult = {
      ...result,
      conversations: [
        { id: "c1", title: "A" },
        { id: "c2", title: "B" },
      ],
    };
    expect(suggestName(two)).toBe("Pasted history");
    expect(suggestName({ ...result, conversations: [{ id: "c1" }] })).toBe("Pasted history");
    expect(suggestName({ ...result, conversations: [] })).toBe("Pasted history");
  });
});

describe("createSession with failure tags", () => {
  const tags = [
    { id: "t1", name: "wrong fact", createdAt: base.now },
    { id: "t2", name: "too long", createdAt: base.now },
  ];

  it("starts the review with the tags in key order, applied to no item", () => {
    const { state, meta } = createSession({ ...base, tags });
    expect(state.tags).toEqual(tags);
    expect(state.reviews).toEqual({});
    expect(state.undo).toEqual([]);
    expect(meta.tagNames).toEqual(["wrong fact", "too long"]);
  });

  it("leaves tagNames off a session that starts with none", () => {
    expect(createSession({ ...base, tags: [] }).meta).not.toHaveProperty("tagNames");
  });
});

describe("parseTagList", () => {
  it.each([
    ["wrong fact\ntoo long", ["wrong fact", "too long"]],
    ["  wrong fact  \n\n\ttoo long\r\n", ["wrong fact", "too long"]],
    ["Too long\ntoo long\nTOO LONG", ["Too long"]],
    ["", []],
  ])("reads %j as %j", (text, names) => {
    expect(parseTagList(text)).toEqual(names);
  });
});
