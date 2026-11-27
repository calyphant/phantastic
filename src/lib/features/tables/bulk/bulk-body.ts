import type { BulkDeleteBody, BulkUpdateBody, WireRow } from "#lib/api/index.ts";
import { fitsBody } from "#lib/domain/tables/grid.ts";
import { rowVersionOf } from "../row-draft.ts";

// The bodies of the bulk routes (D16, D17; spreadsheet.md, "Bulk actions"). A one-column key
// sends `pk_column`; a composite key sends `pks` (delete) or `pk_columns` with every key column
// in each row (update). Key values go back in the form they were read in, which the server
// coerces to the column's type. The confirm token is bound to exactly what the preview was sent,
// so a confirm reuses the body built here, unchanged.

/** At most this many keys in one bulk delete, and rows in one bulk update (tables.md). */
export const BULK_DELETE_CAP = 1000;
export const BULK_UPDATE_CAP = 500;

const keyOf = (pkColumns: readonly string[], row: WireRow) =>
  Object.fromEntries(pkColumns.map((c) => [c, row[c] ?? null]));

/** `pk_column` with `pk_values`, or `pks` for a composite key. */
export function bulkDeleteBody(
  pkColumns: readonly string[],
  rows: readonly WireRow[]
): BulkDeleteBody {
  if (pkColumns.length === 1) {
    const [pkColumn] = pkColumns;
    return { pk_column: pkColumn, pk_values: rows.map((row) => row[pkColumn] ?? null) };
  }
  return { pks: rows.map((row) => keyOf(pkColumns, row)) };
}

/**
 * Each selected row with its key, the values to set and `__version__`: the row as read without
 * its masked columns, so a row changed since it was read is reported stale, never overwritten.
 */
export function bulkUpdateBody(
  pkColumns: readonly string[],
  rows: readonly WireRow[],
  values: WireRow,
  sensitive: readonly string[]
): BulkUpdateBody {
  const shaped = rows.map((row) => ({
    ...keyOf(pkColumns, row),
    ...values,
    __version__: rowVersionOf(row, sensitive),
  }));
  return pkColumns.length === 1
    ? { pk_column: pkColumns[0], rows: shaped }
    : { pk_columns: [...pkColumns], rows: shaped };
}

/** Why a body cannot be sent: over the row cap, or over 1 MiB once encoded. */
export type BulkLimit = "too_many" | "too_large";

/**
 * Checked on the body as it is sent, with `sent` holding what the call adds (the epochs, and
 * `confirmed` with the longest token the route takes), so a confirm can never be the one over.
 */
export function bulkLimit(
  body: BulkDeleteBody | BulkUpdateBody,
  cap: number,
  sent: object = {}
): BulkLimit | null {
  const count =
    "rows" in body ? body.rows.length : (body.pk_values?.length ?? body.pks?.length ?? 0);
  if (count > cap) return "too_many";
  return fitsBody({ ...sent, ...body, confirmed: true, confirm_token: "x".repeat(128) })
    ? null
    : "too_large";
}
