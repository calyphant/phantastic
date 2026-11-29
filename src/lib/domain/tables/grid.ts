import type { ColumnInfo, RowFilter, RowSort, TableDetailResponse } from "#lib/api/index.ts";
import type { Access, Blocker } from "#lib/domain/access/can.ts";
import { decodeValue } from "#lib/domain/values/decode.ts";
import {
  encodeValue,
  type CellInput,
  type EncodeFailure,
  type JsonValue,
} from "#lib/domain/values/encode.ts";
import { encodingType } from "#lib/domain/values/editor-kind.ts";
import { pgKind } from "#lib/domain/values/pg-type.ts";

// The grid's pure rules: paging order, filters, why it cannot write, and the body cap.

/**
 * The person's sort followed by every key column ascending (D5), so offset paging neither repeats
 * nor skips a row. A key column the person already sorts by keeps their direction.
 */
export function stableSort(sort: readonly RowSort[], pkColumns: readonly string[]): RowSort[] {
  const named = new Set(sort.map((s) => s.column));
  return [
    ...sort.map((s) => ({ column: s.column, direction: s.direction ?? "asc" })),
    ...pkColumns
      .filter((c) => !named.has(c))
      .map((column) => ({ column, direction: "asc" as const })),
  ];
}

export type FilterOperator = RowFilter["operator"];

const COMPARE: FilterOperator[] = ["eq", "neq", "gt", "gte", "lt", "lte", "in"];
const TEXT: FilterOperator[] = ["like", "ilike"];
const NULLS: FilterOperator[] = ["is_null", "is_not_null"];

const isRangeColumn = (column: ColumnInfo): boolean => {
  if (column.type_kind === "range") return true;
  const kind = pgKind(encodingType(column));
  const scalar = kind.array ? null : kind.kind;
  return scalar === "range" || scalar === "multirange";
};

/**
 * The operators a column offers (D6). A masked column offers none (`SENSITIVE_COLUMN_QUERY`), nor
 * does a range or multirange column (the route refuses range filters with `400`). `like` and
 * `ilike` cast any column to text, so they are on every other column; comparisons only where the
 * value has an order or an equality the person can type.
 */
export function filterOperators(column: ColumnInfo, sensitive: boolean): FilterOperator[] {
  if (sensitive || isRangeColumn(column)) return [];
  const nulls = column.nullable ? NULLS : [];
  const kind = pgKind(encodingType(column));
  if (kind.array) return [...TEXT, ...nulls];
  switch (kind.kind) {
    case "boolean":
      return ["eq", "neq", ...nulls];
    case "json":
    case "bytea":
    case "vector":
    case "sparsevec":
      return [...TEXT, ...nulls];
    default:
      return [...COMPARE, ...TEXT, ...nulls];
  }
}

/** Whether the person may sort by a column: anything but a masked one (`SENSITIVE_COLUMN_QUERY`). */
export const sortable = (sensitive: boolean): boolean => !sensitive;

/** What a filter takes: nothing for the null checks, a list for `in`, else one value. */
export type FilterInput = CellInput | readonly CellInput[] | undefined;

export type EncodedFilter =
  | { ok: true; filter: RowFilter }
  | { ok: false; reason: EncodeFailure | "no_operator" | "empty_list" };

/**
 * One filter in the column's value encoding (tables.md: "filter with what you read"). `like` and
 * `ilike` take the text as typed on any column; comparisons go through `encodeValue`.
 */
export function encodeFilter(
  column: ColumnInfo,
  operator: FilterOperator,
  input: FilterInput,
  sensitive = false
): EncodedFilter {
  if (!filterOperators(column, sensitive).includes(operator)) {
    return { ok: false, reason: "no_operator" };
  }
  if (operator === "is_null" || operator === "is_not_null") {
    return { ok: true, filter: { column: column.name, operator } };
  }
  if (operator === "like" || operator === "ilike") {
    return typeof input === "string"
      ? { ok: true, filter: { column: column.name, operator, value: input } }
      : { ok: false, reason: "not_text" };
  }
  const type = encodingType(column);
  if (operator === "in") {
    if (!Array.isArray(input)) return { ok: false, reason: "not_an_array" };
    if (input.length === 0) return { ok: false, reason: "empty_list" };
    const values: unknown[] = [];
    for (const item of input as readonly CellInput[]) {
      const encoded = encodeValue(type, item);
      if (!encoded.ok) return encoded;
      values.push(encoded.wire);
    }
    return { ok: true, filter: { column: column.name, operator, value: values } };
  }
  if (input === undefined || Array.isArray(input)) return { ok: false, reason: "not_text" };
  const encoded = encodeValue(type, input as CellInput);
  return encoded.ok
    ? { ok: true, filter: { column: column.name, operator, value: encoded.wire } }
    : encoded;
}

export type GridBlocker =
  /** The key or the structure has not been read: nothing can be said about writing yet (C7). */
  | { reason: "structure_unknown" }
  | { reason: "no_primary_key" }
  | { reason: "masked_key" }
  | { reason: "not_updatable" }
  | { reason: "access"; blocker: Blocker };

export interface GridBlockerInput {
  pkColumns: readonly string[];
  sensitive: readonly string[];
  detail: Pick<TableDetailResponse, "kind" | "columns">;
  /** `can("rows.write", …)` for this connection and viewer. */
  write: Access;
}

/**
 * Why the grid cannot write, the first reason in the doc's order (D25), or `null` when it can.
 * Row writes need only `can_write: yes`; the access part is `can()`'s answer, never re-derived.
 */
export function gridBlocker(input: GridBlockerInput): GridBlocker | null {
  if (input.pkColumns.length === 0) return { reason: "no_primary_key" };
  if (input.pkColumns.some((c) => input.sensitive.includes(c))) return { reason: "masked_key" };
  const columns = input.detail.columns ?? [];
  if (
    input.detail.kind !== "table" &&
    columns.length > 0 &&
    columns.every((c) => c.is_updatable === false)
  ) {
    return { reason: "not_updatable" };
  }
  if (!input.write.allowed) return { reason: "access", blocker: input.write.blocker };
  return null;
}

/**
 * "Filter by this value" from a cell: equal to its value, or `is_null` for NULL. `null` when the
 * column takes neither (masked, a range, a type with no equality) or the value cannot be read
 * back (masked, unreadable), so the menu leaves the item out instead of offering a broken filter.
 */
export function filterForCell(
  column: ColumnInfo,
  wire: unknown,
  sensitive: boolean
): RowFilter | null {
  if (sensitive) return null;
  if (wire === null) {
    const encoded = encodeFilter(column, "is_null", undefined, sensitive);
    return encoded.ok ? encoded.filter : null;
  }
  if (wire === undefined) return null;
  const value = decodeValue(encodingType(column), wire as JsonValue);
  if (value === null || (typeof value === "object" && !Array.isArray(value))) return null;
  const encoded = encodeFilter(column, "eq", value as CellInput, sensitive);
  return encoded.ok ? encoded.filter : null;
}

/**
 * An `ilike` value that finds `text` anywhere in the column. The server runs `"col"::text ILIKE
 * $1` with PostgreSQL's default escape, the backslash, so `%`, `_` and `\` the person typed are
 * escaped: searching `a_b` must not also list `aXb`.
 */
export function likeContains(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Every JSON body is capped at 1 MiB (tables.md, "Request size and row limits"). */
export const BODY_LIMIT = 1024 * 1024;

/** Whether `body` as JSON fits the cap, counted in UTF-8 bytes, as the server counts it. */
export function fitsBody(body: unknown): boolean {
  return new TextEncoder().encode(JSON.stringify(body)).byteLength <= BODY_LIMIT;
}
