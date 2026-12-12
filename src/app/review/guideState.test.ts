import { describe, expect, it } from "vitest";

import { readGuideOpen, writeGuideOpen } from "./guideState";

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

describe("the guide's remembered state", () => {
  it("is open on a first visit", () => {
    expect(readGuideOpen(memoryStorage)).toBe(true);
  });

  it("stays as the visitor left it", () => {
    const storage = memoryStorage();
    writeGuideOpen(() => storage, false);
    expect(readGuideOpen(() => storage)).toBe(false);
    writeGuideOpen(() => storage, true);
    expect(readGuideOpen(() => storage)).toBe(true);
  });

  it("is stored under the app's name", () => {
    const storage = memoryStorage();
    writeGuideOpen(() => storage, false);
    expect(storage.getItem("evalpad:guide")).not.toBeNull();
  });

  it("opens, and saves nothing, when the browser blocks storage", () => {
    expect(readGuideOpen(blocked)).toBe(true);
    expect(() => writeGuideOpen(blocked, false)).not.toThrow();
  });
});
