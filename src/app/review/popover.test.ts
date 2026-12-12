import { describe, expect, it } from "vitest";

import { placePopover } from "./popover";

const size = { width: 100, height: 28 };
const viewport = { width: 1200, height: 800 };

describe("placePopover", () => {
  it("puts the button just under the end of the selection, centred on it", () => {
    expect(placePopover({ top: 200, bottom: 220, right: 500 }, size, viewport)).toEqual({ top: 226, left: 450 });
  });

  it("puts it above the end when there is no room below", () => {
    expect(placePopover({ top: 760, bottom: 780, right: 500 }, size, viewport)).toEqual({ top: 726, left: 450 });
  });

  it("keeps it inside the viewport at the side edges", () => {
    expect(placePopover({ top: 200, bottom: 220, right: 20 }, size, viewport).left).toBe(8);
    expect(placePopover({ top: 200, bottom: 220, right: 1190 }, size, viewport).left).toBe(1092);
  });

  it("keeps it inside the viewport when the end of the selection is scrolled out of view", () => {
    expect(placePopover({ top: -300, bottom: -280, right: 500 }, size, viewport).top).toBe(8);
    expect(placePopover({ top: 1300, bottom: 1320, right: 500 }, size, viewport).top).toBe(764);
  });
});
