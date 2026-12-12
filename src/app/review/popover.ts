// Where the floating Comment button goes, from the rectangle at the end of the selection.

export interface Size {
  width: number;
  height: number;
}

const MARGIN = 8;
const GAP = 6;

/** Under the end of the selection, or above it near the bottom edge; always inside the viewport. */
export function placePopover(
  end: { top: number; bottom: number; right: number },
  size: Size,
  viewport: Size,
): { top: number; left: number } {
  const below = end.bottom + GAP;
  const top = below + size.height <= viewport.height - MARGIN ? below : end.top - GAP - size.height;
  return {
    top: clamp(top, MARGIN, viewport.height - size.height - MARGIN),
    left: clamp(end.right - size.width / 2, MARGIN, viewport.width - size.width - MARGIN),
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}
