import type { Snippet } from "svelte";

export interface Column<T> {
  id: string;
  header: string;
  /** Text for the cell. `cell` takes over when the cell needs markup (a badge, a link). */
  value?: (row: T) => string;
  cell?: Snippet<[T]>;
  /** The server can sort by it. The table only asks; the server orders the rows. */
  sortable?: boolean;
  /** A CSS grid track, such as `12rem` or `minmax(8rem, 1fr)`. Defaults to `minmax(8rem, 1fr)`. */
  width?: string;
}

export interface Sort {
  column: string;
  direction: "asc" | "desc";
}
