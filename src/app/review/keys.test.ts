import { describe, expect, it } from "vitest";

import { commandFor } from "./keys";

const press = (key: string, mods: { shift?: boolean; meta?: boolean; ctrl?: boolean; alt?: boolean } = {}) =>
  commandFor({
    key,
    shiftKey: mods.shift ?? false,
    metaKey: mods.meta ?? false,
    ctrlKey: mods.ctrl ?? false,
    altKey: mods.alt ?? false,
  });

describe("commandFor", () => {
  it("maps each plain key of the table to its command", () => {
    expect(press("g")).toEqual({ type: "good" });
    expect(press("b")).toEqual({ type: "bad" });
    expect(press("s")).toEqual({ type: "notSure" });
    expect(press("t")).toEqual({ type: "newTag" });
    expect(press("n")).toEqual({ type: "note" });
    expect(press("c")).toEqual({ type: "comment" });
    expect(press("j")).toEqual({ type: "next" });
    expect(press("ArrowRight")).toEqual({ type: "next" });
    expect(press("k")).toEqual({ type: "prev" });
    expect(press("ArrowLeft")).toEqual({ type: "prev" });
    expect(press("z")).toEqual({ type: "undo" });
    expect(press("/")).toEqual({ type: "search" });
    expect(press("e")).toEqual({ type: "export" });
  });

  it("maps 1 to 9 to the tag in that place, counting from zero", () => {
    expect(press("1")).toEqual({ type: "tag", index: 0 });
    expect(press("9")).toEqual({ type: "tag", index: 8 });
    expect(press("0")).toBeNull();
  });

  it("takes ? however the keyboard layout produces it", () => {
    expect(press("?", { shift: true })).toEqual({ type: "guide" });
    expect(press("?")).toEqual({ type: "guide" });
  });

  it("reads / and the digits whether or not the layout needs Shift for them", () => {
    // German layouts type / as Shift+7; French AZERTY types digits with Shift.
    expect(press("/", { shift: true })).toEqual({ type: "search" });
    expect(press("1", { shift: true })).toEqual({ type: "tag", index: 0 });
    expect(press("9", { shift: true })).toEqual({ type: "tag", index: 8 });
  });

  it("redoes with Shift+Z and with Cmd or Ctrl plus Shift+Z, and undoes with Cmd or Ctrl+Z", () => {
    expect(press("Z", { shift: true })).toEqual({ type: "redo" });
    expect(press("z", { meta: true })).toEqual({ type: "undo" });
    expect(press("z", { ctrl: true })).toEqual({ type: "undo" });
    expect(press("z", { meta: true, shift: true })).toEqual({ type: "redo" });
    expect(press("Z", { ctrl: true, shift: true })).toEqual({ type: "redo" });
  });

  it("ignores a letter key held with Shift, Alt, Cmd or Ctrl, so the browser's own shortcuts keep working", () => {
    expect(press("G", { shift: true })).toBeNull();
    expect(press("g", { meta: true })).toBeNull();
    expect(press("c", { ctrl: true })).toBeNull();
    expect(press("b", { alt: true })).toBeNull();
    expect(press("ArrowRight", { shift: true })).toBeNull();
    expect(press("z", { alt: true })).toBeNull();
  });

  it("reads a capital letter typed with Caps Lock on as the plain key", () => {
    expect(press("G")).toEqual({ type: "good" });
  });

  it("ignores keys that are not in the table", () => {
    expect(press("x")).toBeNull();
    expect(press("Enter")).toBeNull();
    expect(press(" ")).toBeNull();
  });
});

describe("commandFor in a scoring round", () => {
  const score = (key: string, shift = false) =>
    commandFor({ key, shiftKey: shift, metaKey: false, ctrlKey: false, altKey: false }, "score");

  it("maps the digits to the score they name", () => {
    expect(score("1")).toEqual({ type: "score", value: 1 });
    expect(score("4")).toEqual({ type: "score", value: 4 });
    expect(score("0")).toBeNull();
  });

  it("ignores the keys for verdicts, tags, the note and the guide", () => {
    for (const key of ["g", "b", "s", "t", "n", "?"]) expect(score(key)).toBeNull();
  });

  it("keeps comments, moving, undo, search and export", () => {
    expect(score("c")).toEqual({ type: "comment" });
    expect(score("j")).toEqual({ type: "next" });
    expect(score("k")).toEqual({ type: "prev" });
    expect(score("z")).toEqual({ type: "undo" });
    expect(score("Z", true)).toEqual({ type: "redo" });
    expect(score("/")).toEqual({ type: "search" });
    expect(score("e")).toEqual({ type: "export" });
  });
});
