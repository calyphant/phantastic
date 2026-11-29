import type { ColumnInfo, RowUpdate } from "#lib/api/index.ts";
import { writable } from "#lib/domain/values/editor-kind.ts";
import type { UpdateRecord } from "./save-row.svelte.ts";

// Undo is an ordinary update (Phase 4 D15, tables.md "Undoing an edit"): `data` is what the
// person's update replaced, as it was read, and `row_version` is what it wrote, as the server
// answered. If anyone changed the row since, the server refuses it with `STALE_ROW`, so an undo
// never overwrites someone else's work. It is single-level and lasts while its toast does.

export interface UndoPlan {
  update: RowUpdate;
  /** Columns left as they are: masked (never read), no longer writable, or gone. */
  leftAsIs: string[];
}

export function undoPlan(record: UpdateRecord, columns: readonly ColumnInfo[]): UndoPlan | null {
  // A column the table no longer has is not writable either: sending it would refuse the whole
  // undo with `UNKNOWN_COLUMN`, and the columns that can go back would not.
  const writableNow = (name: string) => {
    const column = columns.find((c) => c.name === name);
    return column !== undefined && writable(column, "existing");
  };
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
