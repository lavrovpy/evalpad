// An item's place in its conversation: the turns before it, which the review screen shows
// as context and the export carries, and "turn X of Y" in the header.

import type { Item } from "../../contracts/items";

/** Items by conversation id, in turn order. Built once per corpus. */
export type ConversationIndex = Map<string, Item[]>;

export function conversationIndex(items: Item[]): ConversationIndex {
  const index: ConversationIndex = new Map();
  for (const item of items) {
    if (item.conversationId === undefined) continue;
    const list = index.get(item.conversationId);
    if (list) list.push(item);
    else index.set(item.conversationId, [item]);
  }
  for (const list of index.values()) {
    list.sort((a, b) => (a.turn ?? Infinity) - (b.turn ?? Infinity) || a.n - b.n);
  }
  return index;
}

export function placeInConversation(index: ConversationIndex, item: Item): { earlier: Item[]; turn: number; of: number } {
  const list = item.conversationId === undefined ? undefined : index.get(item.conversationId);
  const at = list ? list.indexOf(item) : -1;
  if (!list || at === -1) return { earlier: [], turn: 1, of: 1 };
  return { earlier: list.slice(0, at), turn: at + 1, of: list.length };
}
