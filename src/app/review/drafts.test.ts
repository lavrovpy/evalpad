import { describe, expect, it } from "vitest";

import { readDrafts, withDraft, withoutDraft, writeDrafts, type Draft } from "./drafts";

function memoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => [...data.keys()][index] ?? null,
    removeItem: (key) => void data.delete(key),
    setItem: (key, value) => void data.set(key, value),
  };
}

const blocked = (): Storage => {
  throw new DOMException("The operation is insecure.", "SecurityError");
};

const onFirst: Draft = {
  field: "response",
  mode: "new",
  start: 4,
  end: 18,
  body: "The policy says 30 days.",
  suggestion: "within 30 days",
  forbid: true,
};

describe("comment drafts", () => {
  it("keep one draft per item, so opening another item loses nothing", () => {
    const second: Draft = { field: "prompt", mode: "edit", commentId: "c1", body: "half a thought", suggestion: "", forbid: false };
    const drafts = withDraft(withDraft({}, "item-1", onFirst), "item-2", second);
    expect(drafts["item-1"]).toEqual(onFirst);
    expect(drafts["item-2"]).toEqual(second);
    expect(withoutDraft(drafts, "item-1")).toEqual({ "item-2": second });
  });

  it("survive a reload, per session", () => {
    const storage = memoryStorage();
    writeDrafts(() => storage, "session-a", { "item-1": onFirst });
    expect(readDrafts(() => storage, "session-a")).toEqual({ "item-1": onFirst });
    expect(readDrafts(() => storage, "session-b")).toEqual({});
  });

  it("leave nothing behind once the last draft is saved or cancelled", () => {
    const storage = memoryStorage();
    writeDrafts(() => storage, "session-a", { "item-1": onFirst });
    writeDrafts(() => storage, "session-a", {});
    expect(storage.length).toBe(0);
  });

  it("read as none when storage is blocked or holds something else", () => {
    expect(readDrafts(blocked, "session-a")).toEqual({});
    expect(() => writeDrafts(blocked, "session-a", { "item-1": onFirst })).not.toThrow();

    const storage = memoryStorage();
    writeDrafts(() => storage, "session-a", { "item-1": onFirst });
    const key = storage.key(0) ?? "";
    storage.setItem(key, "not json");
    expect(readDrafts(() => storage, "session-a")).toEqual({});
    storage.setItem(key, JSON.stringify({ "item-1": { field: "elsewhere", body: 3 }, "item-2": onFirst }));
    expect(readDrafts(() => storage, "session-a")).toEqual({ "item-2": onFirst });
  });
});
