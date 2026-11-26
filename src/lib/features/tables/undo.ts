import type { ColumnInfo, RowUpdate } from "#lib/api/index.ts";
import type { UpdateRecord } from "./save-row.svelte.ts";

// Undo is an ordinary update (Phase 4 D15, tables.md "Undoing an edit"): `data` is what the
// person's update replaced, as it was read, and `row_version` is what it wrote, as the server
// answered. If anyone changed the row since, the server refuses it with `STALE_ROW`, so an undo
// never overwrites someone else's work. It is single-level and lasts while its toast does.

export interface UndoPlan {
  update: RowUpdate;
  /** Columns left as they are: masked (never read), or no longer writable. */
  leftAsIs: string[];
}

export function undoPlan(record: UpdateRecord, columns: readonly ColumnInfo[]): UndoPlan | null {
  const writableNow = (name: string) =>
    columns.find((c) => c.name === name)?.is_updatable !== false;
  const data = Object.fromEntries(
    Object.entries(record.replaced).filter(([name]) => writableNow(name))
  );
  const leftAsIs = [
    ...record.notUndoable,
    ...Object.keys(record.replaced).filter((name) => !writableNow(name)),
  ];
  if (Object.keys(data).length === 0) return null;
  return { update: { data, row_version: record.written }, leftAsIs };
}
