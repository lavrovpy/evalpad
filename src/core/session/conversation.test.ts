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

  it("gives items that share a conversation but have no turn no place in it", () => {
    // What the CSV and prompt/response-pair parsers make of rows with the same system prompt.
    const rows = [item(6, "system-1"), item(7, "system-1")];
    const rowIndex = conversationIndex(rows);
    for (const row of rows) expect(placeInConversation(rowIndex, row)).toEqual({ earlier: [], turn: 1, of: 1 });
  });

  it("leaves an item with no turn out of a conversation whose other items have one", () => {
    const mixed = [item(1, "d", 0), item(2, "d"), item(3, "d", 1)];
    expect(placeInConversation(conversationIndex(mixed), mixed[2] as Item)).toMatchObject({
      earlier: [mixed[0]],
      turn: 2,
      of: 2,
    });
  });
});
