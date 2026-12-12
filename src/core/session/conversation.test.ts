import { describe, expect, it } from "vitest";

import type { Item } from "../../contracts/items";
import { conversationIndex, placeInConversation } from "./conversation";

const item = (n: number, conversationId?: string, turn?: number): Item => ({
  id: `i${n}`,
  n,
  prompt: `prompt ${n}`,
  response: `response ${n}`,
  ...(conversationId === undefined ? {} : { conversationId }),
  ...(turn === undefined ? {} : { turn }),
});

describe("placeInConversation", () => {
  const items = [item(1, "a", 0), item(2, "b", 0), item(3, "a", 1), item(4, "a", 2), item(5)];
  const index = conversationIndex(items);

  it("lists the earlier turns of the item's conversation, in order", () => {
    const place = placeInConversation(index, items[3] as Item);
    expect(place.earlier.map((i) => i.n)).toEqual([1, 3]);
    expect(place).toMatchObject({ turn: 3, of: 3 });
  });

  it("gives the first turn no earlier turns", () => {
    expect(placeInConversation(index, items[0] as Item)).toMatchObject({ earlier: [], turn: 1, of: 3 });
  });

  it("treats an item with no conversation as a conversation of one", () => {
    expect(placeInConversation(index, items[4] as Item)).toEqual({ earlier: [], turn: 1, of: 1 });
  });

  it("orders by item number when the source gave no turn", () => {
    const loose = [item(7, "c"), item(6, "c")];
    expect(placeInConversation(conversationIndex(loose), loose[0] as Item)).toMatchObject({ turn: 2, of: 2 });
  });
});
