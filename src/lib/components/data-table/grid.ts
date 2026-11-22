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
