// Pure parts of the data table: the keys a row list may hold, and where a key press moves the
// active cell. Row 0 is the header row; data rows are 1 to `rows`.

/**
 * Rows with a key seen before are dropped, keeping the first. A keyed `each` throws on a repeat,
 * and pages joined from an API can repeat a row (archive entry
 * `keyed-each-duplicate-key-from-api-data.md`).
 */
export function uniqueByKey<T>(rows: readonly T[], key: (row: T) => string): T[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const k = key(row);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

export interface Cell {
  row: number;
  col: number;
}

export interface GridBounds {
  /** Data rows loaded, not counting the header row. */
  rows: number;
  cols: number;
  /** Rows one Page Up or Page Down moves, from the viewport height. */
  page: number;
}

/** The cell a key moves to, or `null` for a key the grid does not handle. */
export function moveCell(key: string, from: Cell, bounds: GridBounds, ctrl: boolean): Cell | null {
  const lastRow = bounds.rows;
  const lastCol = bounds.cols - 1;
  const clampRow = (row: number) => Math.min(lastRow, Math.max(0, row));
  switch (key) {
    case "ArrowDown":
      return { ...from, row: clampRow(from.row + 1) };
    case "ArrowUp":
      return { ...from, row: clampRow(from.row - 1) };
    case "ArrowRight":
      return { ...from, col: Math.min(lastCol, from.col + 1) };
    case "ArrowLeft":
      return { ...from, col: Math.max(0, from.col - 1) };
    case "Home":
      return ctrl ? { row: 0, col: 0 } : { ...from, col: 0 };
    case "End":
      return ctrl ? { row: lastRow, col: lastCol } : { ...from, col: lastCol };
    case "PageDown":
      return { ...from, row: clampRow(from.row + Math.max(1, bounds.page)) };
    case "PageUp":
      return { ...from, row: clampRow(from.row - Math.max(1, bounds.page)) };
    default:
      return null;
  }
}

/** A block of body cells, corners included, with `top <= bottom` and `left <= right`. */
export interface CellRange {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

/** The block two corners span, whichever way the person dragged. */
export function rangeOf(a: Cell, b: Cell): CellRange {
  return {
    top: Math.min(a.row, b.row),
    bottom: Math.max(a.row, b.row),
    left: Math.min(a.col, b.col),
    right: Math.max(a.col, b.col),
  };
}

export const inRange = (range: CellRange | null, row: number, col: number) =>
  range !== null &&
  row >= range.top &&
  row <= range.bottom &&
  col >= range.left &&
  col <= range.right;

/**
 * One value as a TSV field, the way spreadsheets paste it: a field holding a tab, a line break or
 * a quote is quoted, with its quotes doubled.
 */
export function tsvField(text: string): string {
  return /[\t\n\r"]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export const toTsv = (lines: readonly (readonly string[])[]) =>
  lines.map((line) => line.map(tsvField).join("\t")).join("\n");

export interface RangeStats {
  /** Cells holding any value. */
  count: number;
  /** Cells holding a number; `sum` and `average` are over these. */
  numbers: number;
  /** Exact for whole numbers of any size (a `bigint` column), else a float sum. */
  sum: string | null;
  average: number | null;
}

const NUMBER = /^-?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i;
const WHOLE = /^-?\d+$/;

/**
 * Count, sum and average of a block's values, like a spreadsheet's status bar. Whole numbers are
 * added as `BigInt`, so a `bigint` key past 2^53 sums exactly; anything with a fraction falls back
 * to a float sum.
 */
export function rangeStats(values: readonly string[]): RangeStats {
  const filled = values.filter((v) => v !== "");
  const numeric = filled.filter((v) => NUMBER.test(v));
  if (numeric.length === 0) return { count: filled.length, numbers: 0, sum: null, average: null };
  const sum = numeric.every((v) => WHOLE.test(v))
    ? numeric.reduce((total, v) => total + BigInt(v), 0n).toString()
    : String(numeric.reduce((total, v) => total + Number(v), 0));
  return {
    count: filled.length,
    numbers: numeric.length,
    sum,
    average: Number(sum) / numeric.length,
  };
}

/** A key that types into a cell: one printable character with no command modifier. */
export const isTypingKey = (event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">) =>
  event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
