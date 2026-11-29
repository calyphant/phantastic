import type { Client } from "./client";
import { isApiError, toApiError } from "./errors";
import {
  bulkDeleteEndpointApiV1TablesConnectionIdTableNameRowsBulkDeletePost,
  bulkUpdateEndpointApiV1TablesConnectionIdTableNameRowsBulkUpdatePost,
  claimRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPost,
  claimRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPost,
  deleteRowByKeyEndpointApiV1TablesConnectionIdTableNameRowsDeletePost,
  deleteRowEndpointApiV1TablesConnectionIdTableNameRowsPkValueDelete,
  exportTableCsvApiV1TablesConnectionIdTableNameExportCsvGet,
  exportTableJsonApiV1TablesConnectionIdTableNameExportJsonGet,
  fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
  getDisplayColumnsEndpointApiV1TablesConnectionIdDisplayColumnsGet,
  getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet,
  getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet,
  insertRowEndpointApiV1TablesConnectionIdTableNameRowsPost,
  listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet,
  listTablesApiV1TablesConnectionIdGet,
  releaseRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockDelete,
  releaseRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockDelete,
  renewRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPut,
  renewRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPut,
  setDisplayColumnApiV1TablesConnectionIdDisplayColumnsPut,
  setSensitiveColumnsApiV1TablesConnectionIdSensitiveColumnsPut,
  updateRowByKeyEndpointApiV1TablesConnectionIdTableNameRowsPatch,
  updateRowEndpointApiV1TablesConnectionIdTableNameRowsPkValuePatch,
} from "./generated/sdk.gen";
import type {
  BulkDeleteRequest,
  BulkDeleteResponse,
  BulkUpdatePreviewItem,
  BulkUpdateRequest,
  BulkUpdateResponse,
  BulkUpdateResultItem,
  BulkUpdateSummary,
  ConstraintViolationDetail,
  DataTableItem,
  DataTableListResponse,
  DeleteRowResponse,
  DisplayColumnSet,
  DisplayColumnsMap,
  FetchRowsRequest,
  ForbiddenErrorResponse,
  ForeignKeyViolationResponse,
  LockClaimResponse,
  LockHolder,
  LockListResponse,
  LockReleasedResponse,
  LockRenewedResponse,
  PendingSchemaChange,
  PrimaryKeyResponse,
  RowFilter,
  RowRefusalResponse,
  RowSort,
  RowsPageResponse,
  SensitiveColumnsMap,
  SensitiveColumnsSet,
  StaleRowConflict,
  TableEpochRow,
  ValueRefusalResponse,
} from "./generated/types.gen";
import {
  zConstraintViolationDetail,
  zForeignKeyViolationDetail,
  zRowLockedDetail,
  zRowRefusalDetail,
  zStaleRowDetail,
  zValueRefusalDetail,
} from "./generated/zod.gen";

export type {
  BulkDeleteResponse,
  BulkUpdatePreviewItem,
  BulkUpdateResponse,
  BulkUpdateResultItem,
  BulkUpdateSummary,
  ConstraintViolationDetail,
  DataTableItem,
  DataTableListResponse,
  DeleteRowResponse,
  DisplayColumnSet,
  DisplayColumnsMap,
  FetchRowsRequest,
  LockClaimResponse,
  LockHolder,
  LockListResponse,
  LockReleasedResponse,
  LockRenewedResponse,
  PendingSchemaChange,
  PrimaryKeyResponse,
  RowFilter,
  RowSort,
  RowsPageResponse,
  SensitiveColumnsMap,
  SensitiveColumnsSet,
  StaleRowConflict,
  TableEpochRow,
};

// The table editor's routes (tables.md). Every call takes a workspace-scoped client and names the
// schema: the routes default `schema_name` to `public`, so leaving it out would read or write the
// wrong table in any other schema. No wrapper here logs a value or keeps one past the call (C9).

/** A row value as the wire carries it (tables.md, "Value encoding"). */
export type WireValue = unknown;
/** A row as the wire carries it: column name to wire value. */
export type WireRow = Record<string, WireValue>;

/** The table a call is about. */
export interface TableRef {
  connectionId: string;
  schema: string;
  table: string;
}

/**
 * How a row is named on a write (D8), decided by `rowAddress()` in `#lib/domain/tables/address.ts`.
 * `path` names one key column whose value fits a path segment; `body` carries the full key.
 */
export type RowAddress =
  { kind: "path"; pkColumn: string; pkValue: string } | { kind: "body"; pk: WireRow };

/** The epochs a write was planned against (D9); `base_object_epochs` is never sent. */
export interface BaseEpochs {
  base_schema_epoch: number;
  base_table_epoch?: number;
}

const pathOf = (ref: TableRef) => ({
  connection_id: ref.connectionId,
  table_name: ref.table,
});

// --- Reads -------------------------------------------------------------------------------------

/** `GET /tables/{id}?schema_name=`: the tables, views and foreign tables of one schema. */
export async function listTables(
  client: Client,
  connectionId: string,
  schemaName: string,
  signal?: AbortSignal
): Promise<DataTableListResponse> {
  const { data } = await listTablesApiV1TablesConnectionIdGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query: { schema_name: schemaName },
    signal,
  });
  return data;
}

/** `GET .../{table}/pk`: the key, the display column, the epochs and pending schema changes. */
export async function getPrimaryKey(
  client: Client,
  ref: TableRef,
  signal?: AbortSignal
): Promise<PrimaryKeyResponse> {
  const { data } = await getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    signal,
  });
  return data;
}

/** The part of `rows/query` the caller chooses; `include_lock_keys` is set by `lockKeys`. */
export type RowsQuery = Omit<FetchRowsRequest, "include_lock_keys">;

/**
 * `POST .../{table}/rows/query`: one page of rows. With `lockKeys`, the answer carries `lock_keys`,
 * one per row in row order, which is the only way the console names a row to the lock routes and
 * matches the `row_lock_*` frames (D7). Send it only where presence is shown: it costs the server a
 * catalog lookup.
 */
export async function queryRows(
  client: Client,
  ref: TableRef,
  query: RowsQuery,
  options: { lockKeys: boolean; signal?: AbortSignal }
): Promise<RowsPageResponse> {
  const { data } = await fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { ...query, include_lock_keys: options.lockKeys },
    signal: options.signal,
  });
  return data;
}

/** `GET .../{table}/locks`: who is editing which row, keyed by the server's lock key. */
export async function listLocks(
  client: Client,
  ref: TableRef,
  signal?: AbortSignal
): Promise<LockListResponse> {
  const { data } = await listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    signal,
  });
  return data;
}

/** `GET /tables/{id}/display-columns`: `"schema.table"` to the column a foreign key picker shows. */
export async function getDisplayColumns(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<DisplayColumnsMap> {
  const { data } = await getDisplayColumnsEndpointApiV1TablesConnectionIdDisplayColumnsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

/** `GET /tables/{id}/sensitive-columns`: `"schema.table"` to its masked columns. */
export async function getSensitiveColumns(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<SensitiveColumnsMap> {
  const { data } = await getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

// --- Row writes --------------------------------------------------------------------------------
// None of these routes is documented as idempotent, so none sends an idempotency key (C14). A
// refused write is never retried here: the caller shows the refusal and the person decides.

/** `POST .../{table}/rows`: `data` holds only the columns the person touched (D14). */
export async function insertRow(
  client: Client,
  ref: TableRef,
  data: WireRow,
  epochs: BaseEpochs
): Promise<WireRow> {
  const { data: row } = await insertRowEndpointApiV1TablesConnectionIdTableNameRowsPost({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { ...epochs, data },
  });
  return row;
}

/** What an update sends besides the address: the changed columns and the row as it was read. */
export interface RowUpdate {
  data: WireRow;
  row_version: WireRow;
}

/**
 * `PATCH .../rows/{pk_value}?pk_column=` or `PATCH .../rows` with the key in the body (D8). Undo is
 * this same call with the replaced values as `data` and the written ones as `row_version` (D15).
 */
export async function updateRow(
  client: Client,
  ref: TableRef,
  address: RowAddress,
  update: RowUpdate,
  epochs: BaseEpochs
): Promise<WireRow> {
  if (address.kind === "path") {
    const { data } = await updateRowEndpointApiV1TablesConnectionIdTableNameRowsPkValuePatch({
      client,
      throwOnError: true,
      path: { ...pathOf(ref), pk_value: address.pkValue },
      query: { schema_name: ref.schema, pk_column: address.pkColumn },
      body: { ...epochs, ...update },
    });
    return data;
  }
  const { data } = await updateRowByKeyEndpointApiV1TablesConnectionIdTableNameRowsPatch({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { ...epochs, ...update, pk: address.pk },
  });
  return data;
}

/**
 * A delete step: a preview (`confirmed: false`) returns the row and a token; the confirm sends that
 * token with the same key and `cascade` (D16). A token is single use.
 */
export type DeleteStep =
  | { confirmed: false; cascade: boolean }
  | { confirmed: true; cascade: boolean; confirm_token: string };

/** `DELETE .../rows/{pk_value}` (its options in the query) or `POST .../rows/delete` (D8). */
export async function deleteRow(
  client: Client,
  ref: TableRef,
  address: RowAddress,
  step: DeleteStep,
  epochs: BaseEpochs
): Promise<DeleteRowResponse> {
  if (address.kind === "path") {
    const { data } = await deleteRowEndpointApiV1TablesConnectionIdTableNameRowsPkValueDelete({
      client,
      throwOnError: true,
      path: { ...pathOf(ref), pk_value: address.pkValue },
      query: { schema_name: ref.schema, pk_column: address.pkColumn, ...epochs, ...step },
    });
    return data;
  }
  const { data } = await deleteRowByKeyEndpointApiV1TablesConnectionIdTableNameRowsDeletePost({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { ...epochs, ...step, pk: address.pk },
  });
  return data;
}

/**
 * `POST .../rows/{pk_value}/lock?pk_column=` or `POST .../rows/lock` (D8). `200` means the caller
 * holds the lock; another member's hold is `409 ROW_LOCKED` (D11).
 */
export async function claimLock(
  client: Client,
  ref: TableRef,
  address: RowAddress
): Promise<LockClaimResponse> {
  if (address.kind === "path") {
    const { data } = await claimRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPost({
      client,
      throwOnError: true,
      path: { ...pathOf(ref), pk_value: address.pkValue },
      query: { schema_name: ref.schema, pk_column: address.pkColumn },
    });
    return data;
  }
  const { data } = await claimRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPost({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { pk: address.pk },
  });
  return data;
}

/**
 * `PUT` on the claim's lock route. The body route takes only the claim's `pk_value` (the server's
 * lock key, as the claim returned it), never the key rebuilt by the client (D7, D8).
 */
export async function renewLock(
  client: Client,
  ref: TableRef,
  address: RowAddress,
  claimed: string
): Promise<LockRenewedResponse> {
  if (address.kind === "path") {
    const { data } = await renewRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPut({
      client,
      throwOnError: true,
      path: { ...pathOf(ref), pk_value: address.pkValue },
      query: { schema_name: ref.schema, pk_column: address.pkColumn },
    });
    return data;
  }
  const { data } = await renewRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPut({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { pk_value: claimed },
  });
  return data;
}

/**
 * `DELETE` on the claim's lock route. `keepalive` lets the request outlive the page on `pagehide`
 * (D12); a release that fails is not retried, since the lock expires by itself.
 */
export async function releaseLock(
  client: Client,
  ref: TableRef,
  address: RowAddress,
  claimed: string,
  options: { keepalive?: boolean } = {}
): Promise<LockReleasedResponse> {
  const keepalive = options.keepalive ?? false;
  if (address.kind === "path") {
    const { data } =
      await releaseRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockDelete({
        client,
        throwOnError: true,
        path: { ...pathOf(ref), pk_value: address.pkValue },
        query: { schema_name: ref.schema, pk_column: address.pkColumn },
        keepalive,
      });
    return data;
  }
  const { data } = await releaseRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockDelete({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { pk_value: claimed },
    keepalive,
  });
  return data;
}

/** A bulk delete body without its epochs: `pk_column` with `pk_values`, or `pks` for a composite key. */
export type BulkDeleteBody = Omit<
  BulkDeleteRequest,
  "base_schema_epoch" | "base_table_epoch" | "base_object_epochs"
>;

/** `POST .../rows/bulk-delete`: preview then confirm with the token, like a single delete (D16). */
export async function bulkDelete(
  client: Client,
  ref: TableRef,
  body: BulkDeleteBody,
  epochs: BaseEpochs
): Promise<BulkDeleteResponse> {
  const { data } = await bulkDeleteEndpointApiV1TablesConnectionIdTableNameRowsBulkDeletePost({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { ...epochs, ...body },
  });
  return data;
}

/** A bulk update body without its epochs. Each row carries its key, the new values and `__version__`. */
export type BulkUpdateBody = Omit<
  BulkUpdateRequest,
  "base_schema_epoch" | "base_table_epoch" | "base_object_epochs"
>;

/** `POST .../rows/bulk-update`: one transaction for the whole batch (D17). */
export async function bulkUpdate(
  client: Client,
  ref: TableRef,
  body: BulkUpdateBody,
  epochs: BaseEpochs
): Promise<BulkUpdateResponse> {
  const { data } = await bulkUpdateEndpointApiV1TablesConnectionIdTableNameRowsBulkUpdatePost({
    client,
    throwOnError: true,
    path: pathOf(ref),
    query: { schema_name: ref.schema },
    body: { ...epochs, ...body },
  });
  return data;
}

// --- Connection settings for a table (stored on the connection, not in the database; D20) ------

/** `PUT /tables/{id}/display-columns`: `column: null` clears it. */
export async function setDisplayColumn(
  client: Client,
  ref: TableRef,
  column: string | null
): Promise<DisplayColumnSet> {
  const { data } = await setDisplayColumnApiV1TablesConnectionIdDisplayColumnsPut({
    client,
    throwOnError: true,
    path: { connection_id: ref.connectionId },
    body: { schema_name: ref.schema, table_name: ref.table, column },
  });
  return data;
}

/**
 * `PUT /tables/{id}/sensitive-columns`: replaces the table's whole list, so the caller reads the
 * list right before and sends it with one column added or removed (D21).
 */
export async function setSensitiveColumns(
  client: Client,
  ref: TableRef,
  columns: string[]
): Promise<SensitiveColumnsSet> {
  const { data } = await setSensitiveColumnsApiV1TablesConnectionIdSensitiveColumnsPut({
    client,
    throwOnError: true,
    path: { connection_id: ref.connectionId },
    body: { schema_name: ref.schema, table_name: ref.table, columns },
  });
  return data;
}

// --- Export ------------------------------------------------------------------------------------

export type ExportFormat = "csv" | "json";

/** One export window: rows `offset` to `offset + limit - 1` in primary key order (D22). */
export interface ExportWindow {
  offset: number;
  limit: number;
}

/**
 * `GET .../export/csv|json` as a stream, for the console's own server route only: the body is
 * passed on unread so the server never holds the export (C28). The caller checks `response.ok`.
 */
export async function exportTable(
  client: Client,
  ref: TableRef,
  format: ExportFormat,
  window: ExportWindow,
  signal?: AbortSignal
): Promise<Response> {
  const options = {
    client,
    throwOnError: false as const,
    parseAs: "stream" as const,
    path: pathOf(ref),
    query: { schema_name: ref.schema, offset: window.offset, limit: window.limit },
    signal,
  };
  const result =
    format === "csv"
      ? await exportTableCsvApiV1TablesConnectionIdTableNameExportCsvGet(options)
      : await exportTableJsonApiV1TablesConnectionIdTableNameExportJsonGet(options);
  // No response means the request itself failed; that is a network error, not an export answer.
  if (!result.response) throw toApiError(null);
  return result.response;
}

// --- Refusals (D10) ----------------------------------------------------------------------------

type ForbiddenCode = ForbiddenErrorResponse["code"];
type ForeignKeyCode = ForeignKeyViolationResponse["code"];
type ConstraintCode = ConstraintViolationDetail["code"];
export type RowRefusalCode = RowRefusalResponse["code"];
export type ValueRefusalCode = ValueRefusalResponse["code"];

/** Every refusal the row routes declare, narrowed to what the console does about it. */
export type TableRefusal =
  | { kind: "constraint"; detail: ConstraintViolationDetail }
  | { kind: "invalid_value"; column: string; expected: string | null }
  | { kind: "unknown_column"; column: string }
  | { kind: "not_writable"; column: string | null }
  | { kind: "masked_write"; column: string | null }
  | { kind: "sensitive_query"; column: string | null }
  | { kind: "invalid_default"; column: string | null }
  | { kind: "pk_mismatch"; expectedColumns: string[] }
  | { kind: "no_primary_key" }
  | { kind: "stale_schema" }
  | { kind: "confirmation_required" }
  | { kind: "row_locked"; holder: LockHolder | null; ttl: number | null }
  | { kind: "stale_row"; conflicts: StaleRowConflict[] }
  | { kind: "foreign_key"; code: ForeignKeyCode; constraint: string; column: string | null }
  | { kind: "insufficient_role" }
  | { kind: "read_only_connection" }
  | { kind: "access_unverified" }
  | { kind: "missing_grant" }
  | { kind: "rls_violation" }
  | { kind: "too_large" }
  | { kind: "rate_limited"; retryAfter: number | null }
  | { kind: "unavailable" }
  | { kind: "not_found" }
  | { kind: "unknown" };

export type TableRefusalKind = TableRefusal["kind"];

// Each list is checked against the generated enum both ways, so a code the backend adds fails the
// build here instead of falling through to `unknown` unnoticed.
const CONSTRAINT_CODES = [
  "CHECK_VIOLATION",
  "NOT_NULL_VIOLATION",
  "VALUE_TOO_LONG",
  "UNIQUE_VIOLATION",
  "EXCLUSION_VIOLATION",
  "VALUE_OUT_OF_RANGE",
  "INVALID_INPUT_SYNTAX",
] as const satisfies readonly ConstraintCode[];
const FOREIGN_KEY_CODES = [
  "FK_VIOLATION",
  "INSERT_FK_VIOLATION",
  "UPDATE_FK_VIOLATION",
  "FK_DELETE_BLOCKED",
] as const satisfies readonly ForeignKeyCode[];
const ROW_REFUSAL_KINDS = {
  INVALID_DEFAULT: "invalid_default",
  COLUMN_NOT_WRITABLE: "not_writable",
  SENSITIVE_COLUMN_QUERY: "sensitive_query",
  MASKED_VALUE_WRITE: "masked_write",
  PK_MISMATCH: "pk_mismatch",
  NO_PRIMARY_KEY: "no_primary_key",
} as const satisfies Record<RowRefusalCode, TableRefusalKind>;
const ACCESS_KINDS = {
  READ_ONLY_CONNECTION: "read_only_connection",
  ACCESS_UNVERIFIED: "access_unverified",
  MISSING_GRANT: "missing_grant",
  RLS_VIOLATION: "rls_violation",
} as const satisfies Partial<Record<ForbiddenCode, TableRefusalKind>>;

type Exhaustive<Listed, Declared> = [Exclude<Declared, Listed>] extends [never] ? true : never;
const constraintsCovered: Exhaustive<(typeof CONSTRAINT_CODES)[number], ConstraintCode> = true;
const foreignKeysCovered: Exhaustive<(typeof FOREIGN_KEY_CODES)[number], ForeignKeyCode> = true;
void constraintsCovered;
void foreignKeysCovered;

const isOneOf = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value);
const hasKey = <T extends object>(map: T, key: string): key is Extract<keyof T, string> =>
  Object.hasOwn(map, key);

/**
 * Narrow a failed row call into a `TableRefusal`, on `code` only (D10). Messages and `db_detail`
 * are never copied out: the database's detail text can quote row values (C9). A body whose code
 * is known but whose detail does not parse is `unknown`, as is anything not declared.
 */
export function tableRefusal(error: unknown): TableRefusal {
  if (!isApiError(error)) return { kind: "unknown" };
  const { status, code, detail } = error;

  // Matched on status: a 413 body is not the envelope, and these carry no code to trust.
  if (status === 413) return { kind: "too_large" };
  if (status === 429) return { kind: "rate_limited", retryAfter: error.retryAfter };
  if (status === 503) return { kind: "unavailable" };
  if (status === 404) return { kind: "not_found" };

  if (isOneOf(CONSTRAINT_CODES, code)) {
    const parsed = zConstraintViolationDetail.safeParse(detail);
    return parsed.success ? { kind: "constraint", detail: parsed.data } : { kind: "unknown" };
  }
  if (isOneOf(FOREIGN_KEY_CODES, code)) {
    const parsed = zForeignKeyViolationDetail.safeParse(detail);
    if (!parsed.success) return { kind: "unknown" };
    return {
      kind: "foreign_key",
      code,
      constraint: parsed.data.constraint,
      column: parsed.data.column ?? null,
    };
  }
  if (code === "INVALID_VALUE" || code === "UNKNOWN_COLUMN") {
    const parsed = zValueRefusalDetail.safeParse(detail);
    if (!parsed.success) return { kind: "unknown" };
    return code === "INVALID_VALUE"
      ? {
          kind: "invalid_value",
          column: parsed.data.column,
          expected: parsed.data.expected ?? null,
        }
      : { kind: "unknown_column", column: parsed.data.column };
  }
  if (hasKey(ROW_REFUSAL_KINDS, code)) {
    const parsed = zRowRefusalDetail.safeParse(detail);
    if (!parsed.success) return { kind: "unknown" };
    const kind = ROW_REFUSAL_KINDS[code];
    if (kind === "pk_mismatch")
      return { kind, expectedColumns: parsed.data.expected_columns ?? [] };
    if (kind === "no_primary_key") return { kind };
    return { kind, column: parsed.data.column ?? null };
  }
  if (code === "ROW_LOCKED") {
    const parsed = zRowLockedDetail.safeParse(detail);
    return parsed.success
      ? { kind: "row_locked", holder: parsed.data.holder ?? null, ttl: parsed.data.ttl ?? null }
      : { kind: "row_locked", holder: null, ttl: null };
  }
  if (code === "STALE_ROW") {
    const parsed = zStaleRowDetail.safeParse(detail);
    return parsed.success
      ? { kind: "stale_row", conflicts: parsed.data.conflicts }
      : { kind: "unknown" };
  }
  if (code === "STALE_SCHEMA") return { kind: "stale_schema" };
  if (code === "CONFIRMATION_REQUIRED") return { kind: "confirmation_required" };
  if (status === 403) {
    if (code === "INSUFFICIENT_ROLE") return { kind: "insufficient_role" };
    if (hasKey(ACCESS_KINDS, code)) return { kind: ACCESS_KINDS[code] };
  }
  return { kind: "unknown" };
}
