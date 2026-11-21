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
