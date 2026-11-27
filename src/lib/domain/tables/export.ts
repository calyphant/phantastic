// The windows a table is exported in (Phase 4 D22; tables.md, "Exporting a whole table"). One
// export is rows `offset` to `offset + limit - 1` in primary key order, at most the plan's
// `export_max_rows`, so a larger table is several files: window `k` starts at `k * cap`.

/** Rows asked for when the plan's cap is not known; the server caps every export anyway. */
export const FALLBACK_EXPORT_ROWS = 10_000;

export interface ExportSlice {
  offset: number;
  limit: number;
  /** 1-based and inclusive, as the menu names them. */
  from: number;
  to: number;
}

export interface ExportPlan {
  windows: ExportSlice[];
  /** One file holds the whole table. */
  whole: boolean;
  /** The row count or the cap was not known: only the first window, and the table may hold more. */
  partial: boolean;
}

export function exportWindows(total: number | null, cap: number | null): ExportPlan {
  if (total === null || cap === null || cap <= 0) {
    const limit = cap && cap > 0 ? cap : FALLBACK_EXPORT_ROWS;
    return { windows: [{ offset: 0, limit, from: 1, to: limit }], whole: false, partial: true };
  }
  if (total <= cap) {
    return {
      windows: [{ offset: 0, limit: cap, from: 1, to: Math.max(total, 1) }],
      whole: true,
      partial: false,
    };
  }
  const windows: ExportSlice[] = [];
  for (let offset = 0; offset < total; offset += cap) {
    windows.push({ offset, limit: cap, from: offset + 1, to: Math.min(offset + cap, total) });
  }
  return { windows, whole: false, partial: false };
}
