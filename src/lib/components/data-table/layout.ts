import type { Column, Density } from "./types.ts";

// Column geometry for the grid, kept pure so it can be tested without a browser.

const DEFAULT_WIDTH = 160;
const DEFAULT_MIN_WIDTH = 56;
const ROW_NUMBER_WIDTH = 48;
const SELECT_WIDTH = 36;

export const ROW_HEIGHT: Record<Density, number> = { compact: 28, comfortable: 40 };

export function columnWidth<T>(column: Column<T>, widths: Readonly<Record<string, number>>) {
  return Math.max(minWidth(column), widths[column.id] ?? column.width ?? DEFAULT_WIDTH);
}

export const minWidth = <T>(column: Column<T>) => column.minWidth ?? DEFAULT_MIN_WIDTH;

/** Gutters (row numbers, selection) come first, then the columns, then a filler track. */
export function gutterWidths(rowNumbers: boolean, selectable: boolean): number[] {
  return [...(rowNumbers ? [ROW_NUMBER_WIDTH] : []), ...(selectable ? [SELECT_WIDTH] : [])];
}

/**
 * The left offset of every sticky track, by grid column index, or `null` for a track that
 * scrolls. Gutters are always frozen; columns are frozen while they are a leading run.
 */
export function stickyOffsets<T>(
  gutters: readonly number[],
  columns: readonly Column<T>[],
  widths: readonly number[]
): (number | null)[] {
  const offsets: (number | null)[] = [];
  let left = 0;
  for (const width of gutters) {
    offsets.push(left);
    left += width;
  }
  let run = true;
  columns.forEach((column, index) => {
    run = run && column.frozen === true;
    offsets.push(run ? left : null);
    if (run) left += widths[index];
  });
  return offsets;
}

/** The CSS grid template: fixed tracks, and a filler so rows still span a wide viewport. */
export function gridTemplate(gutters: readonly number[], widths: readonly number[]): string {
  return [...gutters, ...widths].map((w) => `${w}px`).join(" ") + " minmax(0, 1fr)";
}
