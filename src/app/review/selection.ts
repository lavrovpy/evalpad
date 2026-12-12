// Maps a DOM selection in a rendered field back to offsets of the field's text. FieldText
// renders this structure, and the mapping depends on it:
//
//   [data-field-text]                 the field's container (the region)
//     [data-line=i]                   one block per line of the text
//       [data-line-text]              the line's text: data-start and data-end of the line
//         span|mark [data-start]      one piece of text each, a single text node inside
//       …                             under the line: the composer and comment cards
//     [data-orphans]                  comments whose passage is gone, after every line
//
// Each end of the range becomes a Boundary; textLines.ts turns the pair into offsets.

import { rangeFromBoundaries, splitLines, type Boundary } from "./textLines";

export type Field = "prompt" | "response";

export interface FieldTarget {
  field: Field;
  container: HTMLElement;
  text: string;
}

export interface FieldSelection {
  field: Field;
  start: number;
  end: number;
  range: Range;
}

/**
 * The passage selected in one field, or null when the selection is collapsed, holds only
 * whitespace, or does not have both ends in the same field's container.
 */
export function selectionInFields(selection: Selection | null, targets: FieldTarget[]): FieldSelection | null {
  if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return null;
  const range = selection.getRangeAt(0);
  const target = targets.find((t) => t.container.contains(range.startContainer));
  if (!target || !target.container.contains(range.endContainer)) return null;

  const lines = splitLines(target.text);
  const start = boundaryAt(target.container, lines.length, range.startContainer, range.startOffset);
  const end = boundaryAt(target.container, lines.length, range.endContainer, range.endOffset);
  if (!start || !end) return null;
  const passage = rangeFromBoundaries(target.text, lines, start, end);
  return passage ? { field: target.field, ...passage, range } : null;
}

/** One end of a DOM range, `offset` being a character offset in a text node and a child index in an element. */
export function boundaryAt(container: HTMLElement, lineCount: number, node: Node, offset: number): Boundary | null {
  if (!container.contains(node)) return null;
  if (node === container) return { kind: "gap", before: Math.min(linesBefore(container, offset), lineCount) };

  const element = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
  const line = element?.closest<HTMLElement>("[data-line]");
  // Not in a line: the list of orphaned comments, which comes after the last line.
  if (!element || !line || !container.contains(line)) return { kind: "gap", before: lineCount };

  const index = Number(line.dataset.line);
  // On the line block itself: before its text (child 0) or after it.
  if (node === line) return { kind: "gap", before: offset === 0 ? index : index + 1 };

  const lineText = element.closest<HTMLElement>("[data-line-text]");
  // Under the line: a comment card or the composer.
  if (!lineText || !line.contains(lineText)) return { kind: "gap", before: index + 1 };

  if (node === lineText) {
    // Between pieces, as a triple click or a selection ending at a line break can report it.
    const child = lineText.childNodes[offset];
    const at = child instanceof HTMLElement ? child.dataset.start : lineText.dataset.end;
    return { kind: "text", offset: Number(at) };
  }

  const piece = element.closest<HTMLElement>("[data-start]");
  if (!piece || piece === lineText) return null;
  const pieceStart = Number(piece.dataset.start);
  if (node.nodeType === Node.TEXT_NODE) return { kind: "text", offset: pieceStart + offset };
  // The piece element itself: before its text node (0) or after it.
  return { kind: "text", offset: offset === 0 ? pieceStart : pieceStart + (piece.textContent ?? "").length };
}

function linesBefore(container: HTMLElement, childIndex: number): number {
  let count = 0;
  const children = container.childNodes;
  for (let i = 0; i < childIndex && i < children.length; i++) {
    const child = children[i];
    if (child instanceof HTMLElement && child.hasAttribute("data-line")) count++;
  }
  return count;
}

/** The rectangle at the end of a range: the last line box it covers, or its whole box when it has none. */
export function endRect(range: Range): { top: number; bottom: number; right: number } {
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0 || r.height > 0);
  return rects[rects.length - 1] ?? range.getBoundingClientRect();
}
