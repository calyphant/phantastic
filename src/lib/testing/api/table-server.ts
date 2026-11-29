import { cleanup } from "vitest-browser-svelte";
import type { FetchRowsRequest } from "#lib/api/generated/types.gen.ts";
import { answerRows } from "./fixtures/grid";
import {
  displayColumns,
  lockKeyOf,
  primaryKeyOf,
  sensitiveColumns,
  tableDetails,
  tableRows,
} from "./fixtures/tables";
import { handle, op, sessionFresh, type ResolverInfo } from "./handlers";
import { worker } from "./worker";

// One table served through msw for the table editor's specs: every read the grid makes, and
// every row write recorded with its body so a spec can assert exactly what was sent. A write
// answers from `answers` when given, so a spec can refuse it with `problem(...)`.

type Answer = (body: Record<string, unknown>, info: ResolverInfo) => Response | object;

export interface TableAnswers {
  insert?: Answer;
  update?: Answer;
  claim?: Answer;
  remove?: Answer;
  bulkDelete?: Answer;
  bulkUpdate?: Answer;
  displayColumn?: Answer;
  sensitive?: Answer;
  locks?: () => object;
  /** `GET .../pk`, for a spec that moves the schema epoch or fails the read. */
  pk?: () => Response | object;
}

export interface Sent {
  route: string;
  /** The query string, for the path routes that carry their options there. */
  query: Record<string, string>;
  body: Record<string, unknown>;
}

export interface TableCalls {
  inserts: Sent[];
  updates: Sent[];
  claims: Sent[];
  releases: Sent[];
  deletes: Sent[];
  bulkDeletes: Sent[];
  bulkUpdates: Sent[];
  displayColumn: Sent[];
  sensitive: Sent[];
  sensitiveReads: number;
}

const queryOf = (request: ResolverInfo["request"]) =>
  Object.fromEntries(new URL(request.url).searchParams);
const bodyOf = async (request: ResolverInfo["request"]): Promise<Record<string, unknown>> => {
  const text = await request.text();
  return text ? (JSON.parse(text) as Record<string, unknown>) : {};
};

/** A row as stored, found by its single-column key, with the update's `data` laid over it. */
function rowAfter(table: string, key: Record<string, unknown>, data: Record<string, unknown>) {
  const pk = tableDetails[table]?.primary_key ?? [];
  const found = tableRows[table]?.find((row) => pk.every((c) => String(row[c]) === String(key[c])));
  return { ...(found ?? key), ...data };
}

export function serveTable(table: string, answers: TableAnswers = {}): TableCalls {
  const calls: TableCalls = {
    inserts: [],
    updates: [],
    claims: [],
    releases: [],
    deletes: [],
    bulkDeletes: [],
    bulkUpdates: [],
    displayColumn: [],
    sensitive: [],
    sensitiveReads: 0,
  };
  const pkColumns = tableDetails[table]?.primary_key ?? [];
  const record =
    (list: Sent[], route: string, answer: Answer | undefined, fallback: Answer) =>
    async (info: ResolverInfo) => {
      const body = await bodyOf(info.request.clone());
      list.push({ route, query: queryOf(info.request), body });
      return (answer ?? fallback)(body, info) as never;
    };
  const keyFrom = (info: ResolverInfo, body: Record<string, unknown>) =>
    "pk_value" in info.params
      ? { [queryOf(info.request).pk_column ?? pkColumns[0]]: info.params.pk_value }
      : ((body.pk as Record<string, unknown>) ?? {});

  worker.use(
    sessionFresh(),
    handle(op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost, async ({ request }) =>
      answerRows(table, (await request.json()) as FetchRowsRequest)
    ),
    handle(
      op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet,
      () => (answers.locks?.() ?? { locks: [] }) as never
    ),
    handle(
      op.getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet,
      () => (answers.pk?.() ?? primaryKeyOf(table)) as never
    ),
    handle(op.getTableApiV1SchemaConnectionIdTablesTableNameGet, () => tableDetails[table]),
    handle(op.getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet, () => {
      calls.sensitiveReads += 1;
      return sensitiveColumns;
    }),
    handle(
      op.getDisplayColumnsEndpointApiV1TablesConnectionIdDisplayColumnsGet,
      () => displayColumns
    ),
    handle(
      op.insertRowEndpointApiV1TablesConnectionIdTableNameRowsPost,
      record(calls.inserts, "insert", answers.insert, (body) => ({
        id: "42",
        ...(body.data as object),
      }))
    ),
    ...[
      op.updateRowEndpointApiV1TablesConnectionIdTableNameRowsPkValuePatch,
      op.updateRowByKeyEndpointApiV1TablesConnectionIdTableNameRowsPatch,
    ].map((route, index) =>
      handle(
        route,
        record(calls.updates, index === 0 ? "path" : "body", answers.update, (body, info) =>
          rowAfter(table, keyFrom(info, body), body.data as Record<string, unknown>)
        )
      )
    ),
    ...[
      op.claimRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPost,
      op.claimRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPost,
    ].map((route, index) =>
      handle(
        route,
        record(calls.claims, index === 0 ? "path" : "body", answers.claim, (body, info) => {
          const key = keyFrom(info, body);
          return {
            conflict: false,
            lock_key: lockKeyOf(table, key),
            pk_value: lockKeyOf(table, key),
            redis_available: true,
            ttl: 30,
          };
        })
      )
    ),
    ...[
      op.renewRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPut,
      op.renewRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPut,
    ].map((route) => handle(route, () => ({ renewed: true }) as never)),
    ...[
      op.releaseRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockDelete,
      op.releaseRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockDelete,
    ].map((route, index) =>
      handle(
        route,
        record(calls.releases, index === 0 ? "path" : "body", undefined, () => ({
          released: true,
        }))
      )
    ),
    ...[
      op.deleteRowEndpointApiV1TablesConnectionIdTableNameRowsPkValueDelete,
      op.deleteRowByKeyEndpointApiV1TablesConnectionIdTableNameRowsDeletePost,
    ].map((route, index) =>
      handle(
        route,
        record(calls.deletes, index === 0 ? "path" : "body", answers.remove, (body, info) => {
          const confirmed =
            index === 0 ? queryOf(info.request).confirmed === "true" : body.confirmed;
          const row = rowAfter(table, keyFrom(info, body), {});
          return confirmed
            ? { confirmed: true, deleted: true }
            : { confirmed: false, row, confirm_token: "tok-1", message: "m" };
        })
      )
    ),
    handle(
      op.bulkDeleteEndpointApiV1TablesConnectionIdTableNameRowsBulkDeletePost,
      record(calls.bulkDeletes, "bulk-delete", answers.bulkDelete, (body) => {
        const keys = (body.pk_values ?? body.pks ?? []) as unknown[];
        return body.confirmed
          ? { confirmed: true, deleted: keys.length }
          : {
              confirmed: false,
              would_delete: keys.length,
              sample_pks: keys.slice(0, 3),
              confirm_token: "bulk-tok",
            };
      })
    ),
    handle(
      op.bulkUpdateEndpointApiV1TablesConnectionIdTableNameRowsBulkUpdatePost,
      record(calls.bulkUpdates, "bulk-update", answers.bulkUpdate, (body) => {
        const rows = body.rows as Record<string, unknown>[];
        const keyOf = (row: Record<string, unknown>) =>
          body.pk_column
            ? row[body.pk_column as string]
            : Object.fromEntries(pkColumns.map((c) => [c, row[c]]));
        if (body.confirmed) {
          return {
            confirmed: true,
            updated: rows.length,
            results: rows.map((row) => ({ pk: keyOf(row), status: "updated" })),
          };
        }
        return {
          confirmed: false,
          confirm_token: "upd-tok",
          summary: { would_update: rows.length, not_found: 0, locked: 0, stale: 0 },
          preview: rows.map((row) => {
            const proposed = Object.fromEntries(
              Object.entries(row).filter(([c]) => c !== "__version__" && !pkColumns.includes(c))
            );
            const version = (row.__version__ ?? {}) as Record<string, unknown>;
            return {
              pk: keyOf(row),
              status: "would_update",
              current: version,
              proposed,
              changes: Object.fromEntries(
                Object.entries(proposed).map(([c, to]) => [c, { from: version[c] ?? null, to }])
              ),
              lock_holder: null,
              stale_conflicts: [],
            };
          }),
        };
      })
    ),
    handle(
      op.setDisplayColumnApiV1TablesConnectionIdDisplayColumnsPut,
      record(calls.displayColumn, "display", answers.displayColumn, (body) => ({
        connection_id: "c",
        table: `${body.schema_name}.${body.table_name}`,
        display_column: body.column ?? null,
      }))
    ),
    handle(
      op.setSensitiveColumnsApiV1TablesConnectionIdSensitiveColumnsPut,
      record(calls.sensitive, "sensitive", answers.sensitive, (body) => ({
        connection_id: "c",
        table: `${body.schema_name}.${body.table_name}`,
        sensitive_columns: body.columns,
        display_column_cleared: null,
      }))
    )
  );
  return calls;
}

/**
 * Unmount the editor at the end of its own test, while its handlers are still in place, and let
 * what unmounting sends (a lock release, a last read) land. `vitest-browser-svelte` would
 * otherwise unmount it at the start of the next test, after the handlers were reset, and its
 * requests would fail that test as unhandled. Call it in an `afterEach` of each editor spec.
 */
export async function unmountEditor(): Promise<void> {
  cleanup();
  await new Promise((resolve) => setTimeout(resolve, 100));
}
