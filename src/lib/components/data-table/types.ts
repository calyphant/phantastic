import type { Snippet } from "svelte";

export interface Column<T> {
  id: string;
  header: string;
  /** A second header line, such as the PostgreSQL type (`int8`, `timestamptz`). */
  type?: string;
  /** Text for the cell. `cell` takes over when the cell needs markup (a badge, a NULL marker). */
  value?: (row: T) => string;
  cell?: Snippet<[T]>;
  /** The server can sort by it. The table only asks; the server orders the rows. */
  sortable?: boolean;
  /** Starting width in pixels. Defaults to 160. The person can resize it. */
  width?: number;
  /** Narrowest the column can be resized to. Defaults to 56. */
  minWidth?: number;
  /** `end` for numbers, so digits line up. */
  align?: "start" | "end";
  /** Stays in view while scrolling sideways. Only a run of frozen columns at the start counts. */
  frozen?: boolean;
}

export interface Sort {
  column: string;
  direction: "asc" | "desc";
}

export type Density = "compact" | "comfortable";

/** The active cell, for a bar that shows or edits it (a formula bar). */
/** The cell a context menu opened on, with the block it sits in (when it is inside one). */
export interface MenuTarget<T> extends ActiveCell<T> {
  /** The block of cells the menu acts on: the range, or this one cell. */
  block: { rows: number; cols: number } | null;
}

export interface ActiveCell<T> {
  /** The row, or `undefined` on the header row or a row not loaded yet. */
  row: T | undefined;
  /** The column, or `undefined` on a gutter (row number, selection). */
  column: Column<T> | undefined;
  /** The row's 1-based position; 0 is the header row. */
  rowIndex: number;
  /** Do what Enter does on the cell: edit it, sort by it, select it. */
  activate: () => void;
}
