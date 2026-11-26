import type { BaseEpochs, PrimaryKeyResponse, RowAddress, WireRow } from "#lib/api/index.ts";

// How the console names one row to the server, decided in one place (Phase 4 D7, D8, D9).

export type NoAddress = { kind: "none"; reason: "no_primary_key" | "masked_key" };
export type RowTarget = RowAddress | NoAddress;

/** The path segment form of a key value: digits, text, a UUID or an ISO time, never JSON. */
function pathText(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return typeof value === "string" && value !== "" ? value : null;
}

/**
 * Which row routes name this row (spreadsheet.md, "Which row routes to call"). One key column
 * whose value has no `/` and is not `lock` uses the path routes, with `pk_column` always sent,
 * since the route defaults it to `id`. Anything else keyed uses the body routes with the full key.
 * No key, or a masked key column, gives no address: every keyed call would be refused.
 */
export function rowAddress(
  pkColumns: readonly string[],
  row: WireRow,
  sensitive: readonly string[]
): RowTarget {
  if (pkColumns.length === 0) return { kind: "none", reason: "no_primary_key" };
  if (pkColumns.some((c) => sensitive.includes(c))) return { kind: "none", reason: "masked_key" };
  if (pkColumns.length === 1) {
    const [pkColumn] = pkColumns;
    const text = pathText(row[pkColumn]);
    // `%2F` is decoded before routing, and `lock` would name the lock route itself.
    if (text !== null && !text.includes("/") && text !== "lock") {
      return { kind: "path", pkColumn, pkValue: text };
    }
  }
  return { kind: "body", pk: Object.fromEntries(pkColumns.map((c) => [c, row[c]])) };
}

/**
 * A row's identity in the edit layer and the selection (D7): the server's lock key when there is
 * one, or else a string of its key values that is only ever compared with other identities. The
 * two forms carry different prefixes so a key value can never pass for a lock key.
 */
export function rowIdentity(
  lockKey: string | null | undefined,
  pkColumns: readonly string[],
  row: WireRow
): string {
  if (typeof lockKey === "string") return `lock:${lockKey}`;
  const values = pkColumns.length > 0 ? pkColumns.map((c) => row[c] ?? null) : row;
  return `row:${JSON.stringify(values)}`;
}

/**
 * The epochs a write was planned against (D9): the schema epoch from `GET .../pk`, and this
 * table's own epoch when it has one. `base_object_epochs` is never sent.
 */
export function baseEpochs(pk: PrimaryKeyResponse, schema: string, table: string): BaseEpochs {
  const own = pk.object_schema_epochs.find(
    (row) => row.object_type === "table" && row.object_name === table && row.schema_name === schema
  );
  return own
    ? { base_schema_epoch: pk.schema_epoch, base_table_epoch: own.epoch }
    : { base_schema_epoch: pk.schema_epoch };
}
