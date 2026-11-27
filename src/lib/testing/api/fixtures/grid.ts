import type {
  ConnectionResponse,
  FetchRowsRequest,
  RowFilter,
  TableDetailResponse,
} from "#lib/api/generated/types.gen.ts";
import { readWriteConnection } from "./connections";
import {
  BIG_TOTAL,
  bigRow,
  displayColumns,
  enumsBySchema,
  lockKeyOf,
  primaryKeyOf,
  readRows,
  sensitiveColumns,
  tableDetails,
} from "./tables";
import { workspaces } from "./teams";
import { signedInUser } from "./users";

// What a grid spec needs: the page's input with every seed read, and an answer for `rows/query`
// over the fixtures that honours filters well enough for the states the specs cover.

type Settled<T> = { ok: true; data: T } | { ok: false; status: number };

export function gridInput(
  table: string,
  overrides: Partial<{
    connection: ConnectionResponse;
    role: string | null;
    guest: boolean;
    detail: TableDetailResponse;
    seedRows: boolean;
    /** The page's read of the key failed with this status, as when the database is asleep. */
    pkFailed: number;
  }> = {}
) {
  const detail = overrides.detail ?? tableDetails[table];
  const pk = { ...primaryKeyOf(table), pk_columns: detail.primary_key ?? [] };
  const rows = readRows(table, detail.schema);
  const ok = <T>(data: T): Settled<T> => ({ ok: true, data });
  return {
    workspaceId: workspaces.owner.id,
    connection: overrides.connection ?? readWriteConnection,
    role: overrides.role === undefined ? "owner" : overrides.role,
    guest: overrides.guest ?? false,
    impersonating: false,
    userId: signedInUser.id,
    schema: detail.schema,
    table,
    seeds: {
      pk:
        overrides.pkFailed === undefined
          ? ok(pk)
          : ({ ok: false, status: overrides.pkFailed } as Settled<never>),
      detail: ok(detail),
      display: ok(displayColumns),
      sensitive: ok(sensitiveColumns),
      enums: enumsBySchema[detail.schema]?.enums ?? [],
      firstPage:
        overrides.seedRows === false || overrides.pkFailed !== undefined
          ? ({ ok: false, status: 0 } as Settled<never>)
          : ok(
              table === "big"
                ? answerRows("big", { limit: 200, offset: 0 })
                : {
                    rows,
                    total: rows.length,
                    limit: 200,
                    offset: 0,
                    columns: (detail.columns ?? []).map((c) => c.name),
                    lock_keys: rows.map((row) => lockKeyOf(table, row)),
                  }
            ),
      loadedAt: Date.now(),
    },
  };
}

const matches = (row: Record<string, unknown>, filter: RowFilter) => {
  const value = row[filter.column];
  switch (filter.operator) {
    case "is_null":
      return value === null;
    case "is_not_null":
      return value !== null;
    case "eq":
      return String(value) === String(filter.value);
    case "ilike":
      return new RegExp(`^${String(filter.value).replace(/%/g, ".*")}$`, "i").test(String(value));
    default:
      return true;
  }
};

/** `rows/query` over the fixtures: `big` made from the offset, the rest filtered in memory. */
export function answerRows(table: string, body: FetchRowsRequest) {
  const offset = body.offset ?? 0;
  const limit = body.limit ?? 100;
  if (table === "big" && !(body.filters ?? []).length) {
    const rows = [];
    for (let i = offset; i < Math.min(BIG_TOTAL, offset + limit); i += 1) rows.push(bigRow(i));
    return {
      rows,
      total: BIG_TOTAL,
      limit,
      offset,
      columns: ["id", "label"],
      lock_keys: rows.map((r) => String(r.id)),
    };
  }
  const all = readRows(table).filter((row) => (body.filters ?? []).every((f) => matches(row, f)));
  const rows = all.slice(offset, offset + limit);
  return {
    rows,
    total: all.length,
    limit,
    offset,
    columns: Object.keys(rows[0] ?? {}),
    lock_keys: rows.map((row) => lockKeyOf(table, row)),
  };
}
