import { describe, expect, it } from "vitest";
import type { ItemDraft } from "../../contracts/items";
import { assignIds } from "./ids";

const draft = (prompt: string, response: string): ItemDraft => ({ prompt, response });

describe("assignIds", () => {
  it("numbers items from 1 in order", () => {
    const items = assignIds([draft("a", "b"), draft("c", "d"), draft("e", "f")]);
    expect(items.map((i) => i.n)).toEqual([1, 2, 3]);
  });

  it("gives the same id to the same history imported twice", () => {
    const drafts = [draft("How do I reset my password?", "Use the link on the sign-in page."), draft("x", "y")];
    expect(assignIds(drafts).map((i) => i.id)).toEqual(assignIds(drafts).map((i) => i.id));
  });

  it("does not let a prompt/response boundary shift collide", () => {
    const [a, b] = assignIds([draft("ab", "c"), draft("a", "bc")]);
    expect(a?.id).not.toBe(b?.id);
  });

  it("suffixes repeated exchanges with -2, -3", () => {
    const [first, second, third, other] = assignIds([
      draft("ping", "pong"),
      draft("ping", "pong"),
      draft("ping", "pong"),
      draft("hello", "hi"),
    ]);
    expect(second?.id).toBe(`${first?.id}-2`);
    expect(third?.id).toBe(`${first?.id}-3`);
    expect(other?.id).not.toContain("-");
  });

  it("keeps every other draft field and does not mutate the drafts", () => {
    const drafts: ItemDraft[] = [{ prompt: "p", response: "r", conversationId: "c1", turn: 0, model: "m" }];
    const snapshot = structuredClone(drafts);
    const [item] = assignIds(drafts);
    expect(item).toMatchObject({ prompt: "p", response: "r", conversationId: "c1", turn: 0, model: "m", n: 1 });
    expect(drafts).toEqual(snapshot);
    expect(drafts[0]).not.toHaveProperty("id");
  });
});
