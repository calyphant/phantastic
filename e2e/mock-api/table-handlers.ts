import { createHash } from "node:crypto";
import { http, HttpResponse, type HttpHandler } from "msw";
import type {
  ConnectionResponse,
  LockHolder,
  RowFilter,
  RowSort,
  WorkspaceRole,
} from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import {
  BIG_TOTAL,
  bigRow,
  displayColumns,
  enumsBySchema,
  MASK,
  otherHolder,
  primaryKeyOf,
  schemaNames,
  sensitiveColumns,
  tableDetails,
  tableLists,
  tableRows,
} from "#lib/testing/api/fixtures/tables.ts";
import { dataOf, state } from "./state.ts";
import { liveDetail } from "./schema-writes.ts";
import { emit } from "./socket-hub.ts";

// Phase 4 task 15: every table route the console calls, over a per-connection copy of the table
// fixtures. Writes follow tables.md: the permission guard (role, then `can_write`), the epochs,
// row locks, `row_version`, masked and computed columns, the rules the fixtures declare, the
// preview-and-token confirms, and a `table_rows_changed` frame after every committed write.
// `big` is made from the offset on each read, never stored, like a real 100,000-row table.

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

type Row = Record<string, unknown>;
type Caller =
  | { kind: "member"; workspaceId: string; role: WorkspaceRole; sub: string; email: string }
  | { kind: "guest"; workspaceId: string };

interface Lock {
  holder: LockHolder;
  /** Epoch milliseconds. */
  expires: number;
}

/** One connection's tables as the mock holds them, copied from the fixtures on first use. */
interface TableStore {
  rows: Map<string, Row[]>;
  sensitive: Record<string, string[]>;
  display: Record<string, string>;
  locks: Map<string, Map<string, Lock>>;
  tokens: Map<string, string>;
  serial: number;
}

const LOCK_TTL_MS = 30_000;
const IDENT = /^[a-zA-Z0-9_]+$/;

const clone = <T>(value: T): T => structuredClone(value);

/**
 * A frame's `entity_id`: the server hashes what changed (a table, or a row of it) into 32 hex
 * digits, and the generated event schemas refuse anything else, so the console drops a frame
 * whose id is a raw name.
 */
const entityOf = (...parts: string[]): string =>
  createHash("md5").update(JSON.stringify(parts)).digest("hex");
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  HttpResponse.json(body as never, { status, headers });

/** A coded refusal: `code` at the top and in `detail`, as every table refusal is. */
const coded = (status: number, code: string, extra: object = {}) =>
  json(status, {
    code,
    error: code,
    detail: { code, message: code, ...extra },
    request_id: "mock",
  });

// The mock's own state, reset with the rest (`resetTables()` from `/__mock/reset`).
let stores = new Map<string, TableStore>();
let exportCap: number | null = null;
let schemaEpoch = 7;

export function resetTables(): void {
  stores = new Map();
  exportCap = null;
  schemaEpoch = 7;
}

function storeOf(connectionId: string): TableStore {
  let store = stores.get(connectionId);
  if (!store) {
    store = {
      rows: new Map(Object.entries(clone(tableRows))),
      sensitive: clone(sensitiveColumns.sensitive_columns),
      display: clone(displayColumns.display_columns),
      locks: new Map(),
      tokens: new Map(),
      serial: 0,
    };
    stores.set(connectionId, store);
  }
  return store;
}

const qualified = (schema: string, table: string) => `${schema}.${table}`;

/** The table's detail, when the fixtures hold it in that schema. */
function detailOf(schema: string, table: string) {
  const detail = tableDetails[table];
  return detail && detail.schema === schema ? detail : undefined;
}

/** The server's canonical lock key (tables.md, "Lock keys"); composite keys as Python's json. */
function lockKey(pkColumns: string[], pk: Row): string {
  if (pkColumns.length === 1) return String(pk[pkColumns[0]]);
  return `[${pkColumns.map((c) => JSON.stringify(String(pk[c]))).join(", ")}]`;
}

function liveLocks(store: TableStore, key: string): Map<string, Lock> {
  let locks = store.locks.get(key);
  if (!locks) store.locks.set(key, (locks = new Map()));
  const now = Date.now();
  for (const [k, lock] of locks) if (lock.expires <= now) locks.delete(k);
  return locks;
}

function masked(store: TableStore, schema: string, table: string, row: Row): Row {
  const hidden = store.sensitive[qualified(schema, table)] ?? [];
  return Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k, hidden.includes(k) ? MASK : v])
  );
}

// --- Values -------------------------------------------------------------------------------------

const asNumber = (v: unknown) =>
  typeof v === "number" ? v : typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : NaN;

function compare(a: unknown, b: unknown): number {
  if (a === b) return 0;
  if (a === null || a === undefined) return 1;
  if (b === null || b === undefined) return -1;
  const x = asNumber(a);
  const y = asNumber(b);
  if (!Number.isNaN(x) && !Number.isNaN(y)) return x - y;
  return String(a).localeCompare(String(b));
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function like(value: unknown, pattern: string, insensitive: boolean): boolean {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const regex = new RegExp(
    `^${pattern
      .replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
      .replace(/%/g, ".*")
      .replace(/_/g, ".")}$`,
    insensitive ? "is" : "s"
  );
  return regex.test(text);
}

function matches(row: Row, filter: RowFilter): boolean {
  const value = row[filter.column];
  switch (filter.operator) {
    case "is_null":
      return value === null || value === undefined;
    case "is_not_null":
      return value !== null && value !== undefined;
    case "eq":
      return compare(value, filter.value) === 0;
    case "neq":
      return compare(value, filter.value) !== 0;
    case "gt":
      return compare(value, filter.value) > 0;
    case "gte":
      return compare(value, filter.value) >= 0;
    case "lt":
      return compare(value, filter.value) < 0;
    case "lte":
      return compare(value, filter.value) <= 0;
    case "in":
      return Array.isArray(filter.value) && filter.value.some((v) => compare(value, v) === 0);
    case "like":
      return like(value, String(filter.value), false);
    case "ilike":
      return like(value, String(filter.value), true);
  }
}

// --- The handlers --------------------------------------------------------------------------------

export function tableHandlers(h: Helpers): HttpHandler[] {
  function caller(info: ResolverInfo): Caller | Response {
    const claims = h.claimsOf(info.request);
    const workspaceId = claims?.workspace_id;
    if (!claims?.sub || !workspaceId) return h.unauthorized();
    if (claims.sub.startsWith("guest:")) return { kind: "guest", workspaceId };
    const role = dataOf(workspaceId).members.find((m) => m.user_id === claims.sub)?.role;
    if (!role) return h.unauthorized();
    const email = state.users.get(claims.sub)?.email ?? "member@example.com";
    return { kind: "member", workspaceId, role, sub: claims.sub, email };
  }

  const roleRefused = (current: WorkspaceRole | null, required: WorkspaceRole) =>
    coded(403, "INSUFFICIENT_ROLE", {
      current_role: current,
      required_role: required,
      allowed_roles: (Object.keys(ROLE_RANK) as WorkspaceRole[]).filter(
        (r) => ROLE_RANK[r] >= ROLE_RANK[required]
      ),
    });

  interface Target {
    who: Caller;
    connection: ConnectionResponse;
    store: TableStore;
  }

  /** The connection in the caller's workspace, with the role check of the route. */
  function connectionFor(
    info: ResolverInfo,
    rule: { min: WorkspaceRole; guest: boolean }
  ): Target | Response {
    const who = caller(info);
    if (who instanceof Response) return who;
    if (who.kind === "guest" && !rule.guest) return roleRefused(null, rule.min);
    if (who.kind === "member" && ROLE_RANK[who.role] < ROLE_RANK[rule.min]) {
      return roleRefused(who.role, rule.min);
    }
    const connection = state.connections.find(
      (c) => c.id === info.params.connection_id && c.workspace_id === who.workspaceId
    );
    if (!connection) return coded(404, "CONNECTION_NOT_FOUND");
    if (state.failing.has(new URL(info.request.url).pathname)) {
      return coded(503, "DATABASE_UNAVAILABLE");
    }
    return { who, connection, store: storeOf(connection.id) };
  }

  interface TableTarget extends Target {
    schema: string;
    table: string;
    pkColumns: string[];
    key: string;
  }

  /** A table route: names checked (422), the table found (404), the role of the route. */
  function tableFor(
    info: ResolverInfo,
    rule: { min: WorkspaceRole; guest: boolean; write?: boolean }
  ): TableTarget | Response {
    const schema = new URL(info.request.url).searchParams.get("schema_name") ?? "public";
    const table = String(info.params.table_name);
    if (!IDENT.test(schema) || !IDENT.test(table)) return coded(422, "INVALID_IDENTIFIER");
    const target = connectionFor(info, rule);
    if (target instanceof Response) return target;
    // A table the schema editor created, renamed or dropped is read as it now stands.
    const detail = liveDetail(target.connection.id, schema, table);
    if (!detail) return coded(404, "TABLE_NOT_FOUND");
    if (rule.write) {
      const access = target.connection.capabilities?.access?.can_write;
      if (access === "unknown") return coded(403, "ACCESS_UNVERIFIED");
      if (access !== "yes") return coded(403, "READ_ONLY_CONNECTION");
    }
    return {
      ...target,
      schema,
      table,
      pkColumns: detail.primary_key ?? [],
      key: qualified(schema, table),
    };
  }

  const isRefusal = (value: unknown): value is Response => value instanceof Response;

  function rowsOf(t: TableTarget): Row[] {
    if (t.table === "big") return [];
    let rows = t.store.rows.get(t.table);
    if (!rows) t.store.rows.set(t.table, (rows = []));
    return rows;
  }

  function changed(t: TableTarget) {
    emit(t.who.workspaceId, {
      event: "table_rows_changed",
      connection_id: t.connection.id,
      schema_name: t.schema,
      table_name: t.table,
      workspace_id: t.who.workspaceId,
      entity_id: entityOf(t.connection.id, t.schema, t.table),
      emitted_at: new Date().toISOString(),
    });
  }

  function epochRefusal(t: TableTarget, body: { base_schema_epoch?: number | null }) {
    if (typeof body.base_schema_epoch === "number" && body.base_schema_epoch < schemaEpoch) {
      return coded(409, "STALE_SCHEMA");
    }
    return null;
  }

  /** A held lock by someone else on this row: the 409 a write or a claim gets. */
  function heldByOther(t: TableTarget, key: string, claim = false): Response | null {
    const lock = liveLocks(t.store, t.key).get(key);
    const sub = t.who.kind === "member" ? t.who.sub : null;
    if (!lock || lock.holder.user_id === sub) return null;
    const ttl = Math.max(1, Math.round((lock.expires - Date.now()) / 1000));
    const { ttl: _ttl, pk_value: _pk, ...holder } = lock.holder;
    void _ttl;
    void _pk;
    return coded(409, "ROW_LOCKED", claim ? { holder, ttl } : { holder });
  }

  /** The key of a row from the path (`pk_value`, `pk_column`) or the body (`pk`). */
  function keyOf(t: TableTarget, info: ResolverInfo, body: { pk?: Row | null }): Row | Response {
    if (t.pkColumns.length === 0) return coded(422, "NO_PRIMARY_KEY");
    const hidden = t.store.sensitive[t.key] ?? [];
    if (info.params.pk_value !== undefined) {
      const column = new URL(info.request.url).searchParams.get("pk_column") ?? "id";
      if (hidden.includes(column)) return coded(422, "SENSITIVE_COLUMN_QUERY", { column });
      if (!t.pkColumns.includes(column)) return coded(400, "UNKNOWN_COLUMN", { column });
      return { [column]: decodeURIComponent(String(info.params.pk_value)) };
    }
    const pk = body.pk ?? {};
    const names = Object.keys(pk);
    if (names.some((c) => hidden.includes(c))) {
      return coded(422, "SENSITIVE_COLUMN_QUERY", {
        column: names.find((c) => hidden.includes(c)),
      });
    }
    if (names.length !== t.pkColumns.length || !t.pkColumns.every((c) => names.includes(c))) {
      return coded(422, "PK_MISMATCH", { expected_columns: t.pkColumns });
    }
    return pk;
  }

  const findRow = (t: TableTarget, pk: Row) =>
    rowsOf(t).findIndex((row) => t.pkColumns.every((c) => compare(row[c], pk[c]) === 0));

  /** The rules of the fixtures: column checks, NOT NULL, unique email and the buyer foreign key. */
  function ruleRefusal(t: TableTarget, row: Row, data: Row, insert: boolean): Response | null {
    const columns = detailOf(t.schema, t.table)?.columns ?? [];
    const hidden = t.store.sensitive[t.key] ?? [];
    for (const [name, value] of Object.entries(data)) {
      const column = columns.find((c) => c.name === name);
      if (!column) return coded(400, "UNKNOWN_COLUMN", { column: name });
      if (column.is_updatable === false) return coded(422, "COLUMN_NOT_WRITABLE", { column: name });
      if (value === MASK && hidden.includes(name)) {
        return coded(422, "MASKED_VALUE_WRITE", { column: name });
      }
      if (/int/.test(column.data_type) && value !== null && typeof value !== "object") {
        if (!/^-?\d+$/.test(String(value))) {
          return coded(400, "INVALID_VALUE", { column: name, expected: "a whole number" });
        }
      }
    }
    const next = { ...row, ...data };
    for (const column of columns) {
      // On insert a column left out takes its default; one with none is NULL.
      const leftOut =
        insert &&
        !(column.name in data) &&
        column.default === null &&
        !column.identity &&
        !column.generated &&
        column.name !== "created_at" &&
        column.name !== "status";
      const nulled = column.name in data && data[column.name] === null;
      if (!column.nullable && (nulled || leftOut)) {
        return coded(422, "NOT_NULL_VIOLATION", {
          table: t.table,
          constraint: null,
          columns: [column.name],
        });
      }
    }
    if (t.table === "users" && typeof next.age === "number" && next.age < 0) {
      return coded(422, "CHECK_VIOLATION", {
        table: "users",
        constraint: "age_not_negative",
        columns: ["age"],
      });
    }
    if (t.table === "line_items" && typeof next.qty === "number" && next.qty <= 0) {
      return coded(422, "CHECK_VIOLATION", {
        table: "line_items",
        constraint: "qty_positive",
        columns: ["qty"],
      });
    }
    if (t.table === "users" && "email" in data) {
      const taken = rowsOf(t).some((r) => r !== row && r.email === data.email);
      if (taken) {
        return coded(409, "UNIQUE_VIOLATION", {
          table: "users",
          constraint: "users_email_key",
          columns: ["email"],
        });
      }
    }
    if (t.table === "line_items" && "buyer_id" in data && data.buyer_id !== null) {
      const users = t.store.rows.get("users") ?? [];
      if (!users.some((u) => String(u.id) === String(data.buyer_id))) {
        return coded(409, insert ? "INSERT_FK_VIOLATION" : "UPDATE_FK_VIOLATION", {
          constraint: "line_items_buyer_fk",
          db_detail: `Key (buyer_id)=(${String(data.buyer_id)}) is not present in table "users".`,
          ...(insert ? { column: "buyer_id" } : {}),
        });
      }
    }
    return null;
  }

  /** `row_version` against the live row, masked columns ignored (tables.md). */
  function staleRefusal(t: TableTarget, live: Row, version: Row | null | undefined) {
    if (!version) return null;
    const hidden = t.store.sensitive[t.key] ?? [];
    const conflicts = Object.entries(version)
      .filter(([column]) => !hidden.includes(column))
      .filter(([column, expected]) => !same(live[column], expected))
      .map(([column, expected]) => ({ column, expected, actual: live[column] }));
    return conflicts.length > 0 ? coded(409, "STALE_ROW", { conflicts }) : null;
  }

  /** Resolve `{"$default": true}` and fill an insert's defaults, as the database would. */
  function applyDefaults(t: TableTarget, data: Row, insert: boolean): Row {
    const columns = detailOf(t.schema, t.table)?.columns ?? [];
    const out: Row = {};
    for (const column of columns) {
      const value = data[column.name];
      const isDefault =
        typeof value === "object" && value !== null && (value as Row).$default === true;
      if (column.name in data && !isDefault) out[column.name] = value;
      else if (insert || isDefault) {
        if (column.name === "id" && column.identity) {
          t.store.serial += 1;
          out.id = String(100 + t.store.serial);
        } else if (column.name === "status") out.status = "active";
        else if (column.name === "created_at")
          out.created_at = new Date().toISOString().replace("Z", "+00:00");
        else out[column.name] = null;
      }
    }
    if (t.table === "users") {
      const email = out.email ?? (data.email as string | undefined);
      if (typeof email === "string") out.email_upper = email.toUpperCase();
    }
    return out;
  }

  /** A preview's token, bound to the exact request it answered (tables.md, single use). */
  function issueToken(t: TableTarget, bound: unknown): string {
    t.store.serial += 1;
    const token = `token-${t.store.serial}`;
    t.store.tokens.set(token, JSON.stringify(bound));
    return token;
  }
  function spendToken(t: TableTarget, token: unknown, bound: unknown): boolean {
    if (typeof token !== "string") return false;
    const expected = t.store.tokens.get(token);
    t.store.tokens.delete(token);
    return expected === JSON.stringify(bound);
  }

  /** Rows of `users` other rows refer to, which a delete without cascade cannot remove. */
  function referenced(t: TableTarget, pk: Row): boolean {
    if (t.table !== "users") return false;
    const items = t.store.rows.get("line_items") ?? [];
    return items.some((item) => String(item.buyer_id) === String(pk.id));
  }

  const fkBlocked = (cascade: boolean) =>
    coded(409, cascade ? "FK_DELETE_BLOCKED" : "FK_VIOLATION", {
      constraint: "line_items_buyer_fk",
      db_detail: 'Key is still referenced from table "line_items".',
    });

  const readBody = async (info: ResolverInfo): Promise<Row> => {
    const text = await info.request.text();
    return text ? (JSON.parse(text) as Row) : {};
  };

  const exportRoute = (format: "csv" | "json") => async (info: ResolverInfo) => {
    const t = tableFor(info, { min: "viewer", guest: false });
    if (isRefusal(t)) return t;
    const q = new URL(info.request.url).searchParams;
    const cap = exportCap ?? 100_000;
    const offset = Number(q.get("offset") ?? 0);
    const limit = Math.min(Number(q.get("limit") ?? cap), cap);
    const all = t.table === "big" ? null : rowsOf(t);
    const total = all ? all.length : BIG_TOTAL;
    const end = Math.min(total, offset + limit);
    const rowAt = (i: number) => masked(t.store, t.schema, t.table, all ? all[i] : bigRow(i));
    const columns = (detailOf(t.schema, t.table)?.columns ?? []).map((c) => c.name);
    const encoder = new TextEncoder();
    // Streamed in chunks, so a test can tell the console's route passes the body on unread.
    let index = offset;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(format === "csv" ? `${columns.join(",")}\n` : "["));
      },
      pull(controller) {
        const stop = Math.min(end, index + 500);
        const parts: string[] = [];
        for (; index < stop; index++) {
          const row = rowAt(index);
          parts.push(
            format === "csv"
              ? `${columns.map((c) => JSON.stringify(row[c] ?? "")).join(",")}\n`
              : `${index > offset ? "," : ""}${JSON.stringify(row)}`
          );
        }
        if (parts.length) controller.enqueue(encoder.encode(parts.join("")));
        if (index >= end) {
          if (format === "json") controller.enqueue(encoder.encode("]"));
          controller.close();
        }
      },
    });
    const truncated: Record<string, string> =
      end < total ? { "x-export-truncated-at": String(end) } : {};
    return new HttpResponse(stream, {
      headers: {
        "content-type": format === "csv" ? "text/csv; charset=utf-8" : "application/json",
        "content-disposition": `attachment; filename="${t.table}.${format}"`,
        ...truncated,
      },
    });
  };

  return [
    handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, (info) => {
      const t = connectionFor(info, { min: "viewer", guest: true });
      return isRefusal(t) ? t : { schemas: [...schemaNames] };
    }),

    handle(op.listTablesApiV1TablesConnectionIdGet, (info) => {
      const schema = new URL(info.request.url).searchParams.get("schema_name") ?? "public";
      if (!IDENT.test(schema)) return coded(422, "INVALID_IDENTIFIER");
      const t = connectionFor(info, { min: "viewer", guest: true });
      return isRefusal(t) ? t : { tables: clone(tableLists[schema] ?? []) };
    }),

    handle(op.getTableApiV1SchemaConnectionIdTablesTableNameGet, (info) => {
      const t = tableFor(info, { min: "viewer", guest: true });
      if (isRefusal(t)) return t;
      // The schema editor's applied changes show here too (Phase 5 task 17).
      const detail = liveDetail(t.connection.id, t.schema, t.table) ?? clone(tableDetails[t.table]);
      const display = t.store.display[t.key] ?? null;
      return {
        ...detail,
        display_column: (t.store.sensitive[t.key] ?? []).includes(display ?? "") ? null : display,
      };
    }),

    handle(op.listEnumsApiV1SchemaConnectionIdEnumsGet, (info) => {
      const schema = new URL(info.request.url).searchParams.get("schema_name") ?? "public";
      const t = connectionFor(info, { min: "viewer", guest: true });
      return isRefusal(t) ? t : clone(enumsBySchema[schema] ?? { enums: [], total: 0 });
    }),

    handle(op.getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet, (info) => {
      const t = tableFor(info, { min: "viewer", guest: true });
      if (isRefusal(t)) return t;
      const pk = primaryKeyOf(t.table);
      const display = t.store.display[t.key] ?? null;
      return { ...pk, schema_epoch: schemaEpoch, display_column: display };
    }),

    handle(op.getDisplayColumnsEndpointApiV1TablesConnectionIdDisplayColumnsGet, (info) => {
      const t = connectionFor(info, { min: "viewer", guest: true });
      return isRefusal(t)
        ? t
        : { connection_id: t.connection.id, display_columns: clone(t.store.display) };
    }),

    handle(op.getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet, (info) => {
      const t = connectionFor(info, { min: "viewer", guest: true });
      return isRefusal(t)
        ? t
        : { connection_id: t.connection.id, sensitive_columns: clone(t.store.sensitive) };
    }),

    handle(op.setDisplayColumnApiV1TablesConnectionIdDisplayColumnsPut, async (info) => {
      const t = connectionFor(info, { min: "admin", guest: false });
      if (isRefusal(t)) return t;
      const body = (await readBody(info)) as {
        schema_name?: string;
        table_name: string;
        column: string | null;
      };
      const key = qualified(body.schema_name ?? "public", body.table_name);
      if (body.column && (t.store.sensitive[key] ?? []).includes(body.column)) {
        return coded(422, "DISPLAY_COLUMN_SENSITIVE", { column: body.column });
      }
      if (body.column) t.store.display[key] = body.column;
      else delete t.store.display[key];
      return { connection_id: t.connection.id, table: key, display_column: body.column };
    }),

    handle(op.setSensitiveColumnsApiV1TablesConnectionIdSensitiveColumnsPut, async (info) => {
      const t = connectionFor(info, { min: "admin", guest: false });
      if (isRefusal(t)) return t;
      const body = (await readBody(info)) as {
        schema_name?: string;
        table_name: string;
        columns: string[];
      };
      const key = qualified(body.schema_name ?? "public", body.table_name);
      t.store.sensitive[key] = [...body.columns];
      let cleared: string | null = null;
      const display = t.store.display[key];
      if (display && body.columns.includes(display)) {
        cleared = display;
        delete t.store.display[key];
      }
      return {
        connection_id: t.connection.id,
        table: key,
        sensitive_columns: [...body.columns],
        display_column_cleared: cleared,
      };
    }),

    handle(op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost, async (info) => {
      const t = tableFor(info, { min: "viewer", guest: true });
      if (isRefusal(t)) return t;
      const body = (await readBody(info)) as {
        filters?: RowFilter[];
        sort?: RowSort[];
        limit?: number;
        offset?: number;
        columns?: string[] | null;
        include_lock_keys?: boolean;
      };
      const hidden = t.store.sensitive[t.key] ?? [];
      const columns = detailOf(t.schema, t.table)?.columns ?? [];
      for (const entry of [...(body.filters ?? []), ...(body.sort ?? [])]) {
        if (hidden.includes(entry.column)) {
          return coded(422, "SENSITIVE_COLUMN_QUERY", { column: entry.column });
        }
        const column = columns.find((c) => c.name === entry.column);
        if (!column) return coded(400, "UNKNOWN_COLUMN", { column: entry.column });
        if ("operator" in entry && column.type_kind === "range") {
          return coded(400, "RANGE_FILTER_UNSUPPORTED");
        }
      }
      const limit = body.limit ?? 100;
      const offset = body.offset ?? 0;
      const filters = body.filters ?? [];
      const sort = body.sort ?? [];
      let page: Row[];
      let total: number;
      const plainBig =
        t.table === "big" &&
        filters.length === 0 &&
        sort.every((s) => s.column === "id" && (s.direction ?? "asc") === "asc");
      if (plainBig) {
        total = BIG_TOTAL;
        page = [];
        for (let i = offset; i < Math.min(BIG_TOTAL, offset + limit); i++) page.push(bigRow(i));
      } else {
        const source =
          t.table === "big" ? Array.from({ length: BIG_TOTAL }, (_, i) => bigRow(i)) : rowsOf(t);
        const kept = source.filter((row) => filters.every((f) => matches(row, f)));
        kept.sort((a, b) => {
          for (const s of sort) {
            const order = compare(a[s.column], b[s.column]);
            if (order !== 0) return s.direction === "desc" ? -order : order;
          }
          return 0;
        });
        total = kept.length;
        page = kept.slice(offset, offset + limit);
      }
      const out = page.map((row) => masked(t.store, t.schema, t.table, row));
      const lockable = t.pkColumns.length > 0 && !t.pkColumns.some((c) => hidden.includes(c));
      return {
        rows: out,
        total,
        limit,
        offset,
        columns: columns.map((c) => c.name),
        ...(body.include_lock_keys
          ? { lock_keys: page.map((row) => (lockable ? lockKey(t.pkColumns, row) : null)) }
          : {}),
      };
    }),

    handle(op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet, (info) => {
      const t = tableFor(info, { min: "viewer", guest: true });
      if (isRefusal(t)) return t;
      const locks = [...liveLocks(t.store, t.key).entries()].map(([pk_value, lock]) => ({
        ...lock.holder,
        pk_value,
        ttl: Math.max(1, Math.round((lock.expires - Date.now()) / 1000)),
      }));
      return { locks };
    }),

    handle(op.insertRowEndpointApiV1TablesConnectionIdTableNameRowsPost, async (info) => {
      const t = tableFor(info, { min: "editor", guest: false, write: true });
      if (isRefusal(t)) return t;
      const body = (await readBody(info)) as { data: Row; base_schema_epoch?: number };
      const stale = epochRefusal(t, body);
      if (stale) return stale;
      const refused = ruleRefusal(t, {}, body.data, true);
      if (refused) return refused;
      const row = applyDefaults(t, body.data, true);
      rowsOf(t).push(row);
      changed(t);
      return json(201, masked(t.store, t.schema, t.table, row)) as never;
    }),

    ...[
      op.updateRowEndpointApiV1TablesConnectionIdTableNameRowsPkValuePatch,
      op.updateRowByKeyEndpointApiV1TablesConnectionIdTableNameRowsPatch,
    ].map((route) =>
      handle(route, async (info) => {
        const t = tableFor(info, { min: "editor", guest: false, write: true });
        if (isRefusal(t)) return t;
        const body = (await readBody(info)) as {
          data: Row;
          row_version?: Row | null;
          pk?: Row;
          base_schema_epoch?: number;
        };
        const stale = epochRefusal(t, body);
        if (stale) return stale;
        const pk = keyOf(t, info, body);
        if (isRefusal(pk)) return pk;
        const index = findRow(t, pk);
        if (index < 0) return coded(404, "ROW_NOT_FOUND");
        const live = rowsOf(t)[index];
        const locked = heldByOther(t, lockKey(t.pkColumns, live));
        if (locked) return locked;
        const conflict = staleRefusal(t, live, body.row_version);
        if (conflict) return conflict;
        const refused = ruleRefusal(t, live, body.data, false);
        if (refused) return refused;
        const next = { ...live, ...applyDefaults(t, body.data, false) };
        if (t.table === "users" && typeof next.email === "string") {
          next.email_upper = next.email.toUpperCase();
        }
        rowsOf(t)[index] = next;
        changed(t);
        return masked(t.store, t.schema, t.table, next);
      })
    ),

    ...[
      op.deleteRowEndpointApiV1TablesConnectionIdTableNameRowsPkValueDelete,
      op.deleteRowByKeyEndpointApiV1TablesConnectionIdTableNameRowsDeletePost,
    ].map((route) =>
      handle(route, async (info) => {
        const t = tableFor(info, { min: "editor", guest: false, write: true });
        if (isRefusal(t)) return t;
        const q = new URL(info.request.url).searchParams;
        const body =
          info.request.method === "DELETE"
            ? {
                confirmed: q.get("confirmed") === "true",
                cascade: q.get("cascade") === "true",
                confirm_token: q.get("confirm_token"),
                base_schema_epoch: q.has("base_schema_epoch")
                  ? Number(q.get("base_schema_epoch"))
                  : undefined,
              }
            : ((await readBody(info)) as {
                confirmed?: boolean;
                cascade?: boolean;
                confirm_token?: string | null;
                pk?: Row;
                base_schema_epoch?: number;
              });
        const stale = epochRefusal(t, body);
        if (stale) return stale;
        const pk = keyOf(t, info, body as { pk?: Row });
        if (isRefusal(pk)) return pk;
        const index = findRow(t, pk);
        if (index < 0) return coded(404, "ROW_NOT_FOUND");
        const live = rowsOf(t)[index];
        const bound = { pk, cascade: body.cascade ?? false };
        if (!body.confirmed) {
          return {
            confirmed: false,
            row: masked(t.store, t.schema, t.table, live),
            confirm_token: issueToken(t, bound),
            message: "Preview",
          };
        }
        if (!spendToken(t, body.confirm_token, bound)) return coded(409, "CONFIRMATION_REQUIRED");
        const locked = heldByOther(t, lockKey(t.pkColumns, live));
        if (locked) return locked;
        if (referenced(t, pk)) return fkBlocked(body.cascade ?? false);
        rowsOf(t).splice(index, 1);
        changed(t);
        return { confirmed: true, deleted: true, row: masked(t.store, t.schema, t.table, live) };
      })
    ),

    handle(
      op.bulkDeleteEndpointApiV1TablesConnectionIdTableNameRowsBulkDeletePost,
      async (info) => {
        const t = tableFor(info, { min: "editor", guest: false, write: true });
        if (isRefusal(t)) return t;
        const body = (await readBody(info)) as {
          pk_column?: string | null;
          pk_values?: unknown[] | null;
          pks?: Row[] | null;
          cascade?: boolean;
          confirmed?: boolean;
          confirm_token?: string | null;
          base_schema_epoch?: number;
        };
        const stale = epochRefusal(t, body);
        if (stale) return stale;
        const keys: Row[] = body.pks
          ? body.pks
          : (body.pk_values ?? []).map((v) => ({ [body.pk_column ?? "id"]: v }));
        if (keys.length > 1000) return coded(422, "TOO_MANY_KEYS");
        for (const key of keys) {
          const names = Object.keys(key);
          if (names.length !== t.pkColumns.length || !t.pkColumns.every((c) => names.includes(c))) {
            return coded(422, "PK_MISMATCH", { expected_columns: t.pkColumns });
          }
        }
        const found = keys.filter((key) => findRow(t, key) >= 0);
        const bound = { keys, cascade: body.cascade ?? false };
        if (!body.confirmed) {
          return {
            confirmed: false,
            would_delete: found.length,
            sample_pks: found.slice(0, 10).map((k) => (body.pks ? k : k[t.pkColumns[0]])),
            confirm_token: issueToken(t, bound),
          };
        }
        if (!spendToken(t, body.confirm_token, bound)) return coded(409, "CONFIRMATION_REQUIRED");
        if (found.some((key) => referenced(t, key))) return fkBlocked(body.cascade ?? false);
        for (const key of found) rowsOf(t).splice(findRow(t, key), 1);
        if (found.length) changed(t);
        return { confirmed: true, deleted: found.length };
      }
    ),

    handle(
      op.bulkUpdateEndpointApiV1TablesConnectionIdTableNameRowsBulkUpdatePost,
      async (info) => {
        const t = tableFor(info, { min: "editor", guest: false, write: true });
        if (isRefusal(t)) return t;
        const body = (await readBody(info)) as {
          pk_column?: string | null;
          pk_columns?: string[] | null;
          rows: Row[];
          confirmed?: boolean;
          confirm_token?: string | null;
          base_schema_epoch?: number;
        };
        const stale = epochRefusal(t, body);
        if (stale) return stale;
        if (body.rows.length > 500) return coded(422, "TOO_MANY_ROWS");
        const keyColumns = body.pk_columns ?? (body.pk_column ? [body.pk_column] : []);
        if (
          keyColumns.length !== t.pkColumns.length ||
          !t.pkColumns.every((c) => keyColumns.includes(c))
        ) {
          return coded(422, "PK_MISMATCH", { expected_columns: t.pkColumns });
        }
        const preview = body.rows.map((sent) => {
          const pk = Object.fromEntries(t.pkColumns.map((c) => [c, sent[c]]));
          const { __version__: version, ...rest } = sent as Row & { __version__?: Row };
          const proposed = Object.fromEntries(
            Object.entries(rest).filter(([c]) => !t.pkColumns.includes(c))
          );
          const index = findRow(t, pk);
          const pkOut = t.pkColumns.length > 1 ? pk : pk[t.pkColumns[0]];
          if (index < 0) {
            return {
              pk: pkOut,
              status: "not_found" as const,
              proposed,
              changes: {},
              stale_conflicts: [],
            };
          }
          const live = rowsOf(t)[index];
          const lock = liveLocks(t.store, t.key).get(lockKey(t.pkColumns, live));
          const sub = t.who.kind === "member" ? t.who.sub : null;
          const changes = Object.fromEntries(
            Object.entries(proposed).map(([c, v]) => [c, { from: live[c], to: v }])
          );
          const current = masked(t.store, t.schema, t.table, live);
          if (lock && lock.holder.user_id !== sub) {
            return {
              pk: pkOut,
              status: "locked" as const,
              proposed,
              changes,
              current,
              lock_holder: lock.holder,
              stale_conflicts: [],
            };
          }
          const hidden = t.store.sensitive[t.key] ?? [];
          const conflicts = Object.entries(version ?? {})
            .filter(([c]) => !hidden.includes(c))
            .filter(([c, v]) => !same(live[c], v))
            .map(([column, expected]) => ({ column, expected, actual: live[column] }));
          if (conflicts.length) {
            return {
              pk: pkOut,
              status: "stale" as const,
              proposed,
              changes,
              current,
              stale_conflicts: conflicts,
            };
          }
          return {
            pk: pkOut,
            status: "would_update" as const,
            proposed,
            changes,
            current,
            stale_conflicts: [],
          };
        });
        const summary = {
          would_update: preview.filter((p) => p.status === "would_update").length,
          not_found: preview.filter((p) => p.status === "not_found").length,
          locked: preview.filter((p) => p.status === "locked").length,
          stale: preview.filter((p) => p.status === "stale").length,
        };
        const bound = body.rows;
        if (!body.confirmed) {
          return { confirmed: false, preview, summary, confirm_token: issueToken(t, bound) };
        }
        if (!spendToken(t, body.confirm_token, bound)) return coded(409, "CONFIRMATION_REQUIRED");
        if (summary.locked > 0) return coded(409, "ROW_LOCKED", { holder: null });
        if (summary.stale > 0) return coded(409, "STALE_ROW", { conflicts: [] });
        for (const sent of body.rows) {
          const pk = Object.fromEntries(t.pkColumns.map((c) => [c, sent[c]]));
          const index = findRow(t, pk);
          if (index < 0) continue;
          const { __version__: _v, ...rest } = sent as Row & { __version__?: Row };
          void _v;
          const data = Object.fromEntries(
            Object.entries(rest).filter(([c]) => !t.pkColumns.includes(c))
          );
          const refused = ruleRefusal(t, rowsOf(t)[index], data, false);
          if (refused) return refused;
          rowsOf(t)[index] = { ...rowsOf(t)[index], ...data };
        }
        if (summary.would_update > 0) changed(t);
        return {
          confirmed: true,
          updated: summary.would_update,
          results: preview.map((p) => ({
            pk: p.pk,
            status: p.status === "not_found" ? ("not_found" as const) : ("updated" as const),
          })),
        };
      }
    ),

    // Locks: path and body routes share one store, keyed by the canonical lock key.
    ...[
      op.claimRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPost,
      op.claimRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPost,
    ].map((route) =>
      handle(route, async (info) => {
        const t = tableFor(info, { min: "editor", guest: false, write: true });
        if (isRefusal(t)) return t;
        if (t.who.kind !== "member") return roleRefused(null, "editor");
        const body = info.params.pk_value === undefined ? await readBody(info) : {};
        const pk = keyOf(t, info, body as { pk?: Row });
        if (isRefusal(pk)) return pk;
        const index = findRow(t, pk);
        const key = lockKey(t.pkColumns, index >= 0 ? rowsOf(t)[index] : pk);
        const other = heldByOther(t, key, true);
        if (other) return other;
        const holder = {
          user_id: t.who.sub,
          user_email: t.who.email,
          claimed_at: new Date().toISOString(),
        };
        liveLocks(t.store, t.key).set(key, { holder, expires: Date.now() + LOCK_TTL_MS });
        emit(t.who.workspaceId, {
          event: "row_lock_claimed",
          connection_id: t.connection.id,
          schema_name: t.schema,
          table_name: t.table,
          pk_value: key,
          holder: { ...holder, pk_value: key },
          workspace_id: t.who.workspaceId,
          entity_id: entityOf(t.connection.id, t.schema, t.table, key),
          emitted_at: new Date().toISOString(),
        });
        return {
          conflict: false,
          lock_key: `lock:${t.connection.id}:${t.key}:${key}`,
          pk_value: key,
          redis_available: true,
          ttl: LOCK_TTL_MS / 1000,
          holder: { ...holder, pk_value: key },
        };
      })
    ),

    ...[
      op.renewRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockPut,
      op.renewRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockPut,
    ].map((route) =>
      handle(route, async (info) => {
        const t = tableFor(info, { min: "editor", guest: false, write: true });
        if (isRefusal(t)) return t;
        const body = info.params.pk_value === undefined ? await readBody(info) : {};
        const key =
          info.params.pk_value !== undefined
            ? decodeURIComponent(String(info.params.pk_value))
            : String(body.pk_value ?? "");
        const lock = liveLocks(t.store, t.key).get(key);
        const sub = t.who.kind === "member" ? t.who.sub : null;
        if (!lock || lock.holder.user_id !== sub) return { renewed: false };
        lock.expires = Date.now() + LOCK_TTL_MS;
        return { renewed: true };
      })
    ),

    ...[
      op.releaseRowLockEndpointApiV1TablesConnectionIdTableNameRowsPkValueLockDelete,
      op.releaseRowLockByKeyEndpointApiV1TablesConnectionIdTableNameRowsLockDelete,
    ].map((route) =>
      handle(route, async (info) => {
        const t = tableFor(info, { min: "viewer", guest: false });
        if (isRefusal(t)) return t;
        const body = info.params.pk_value === undefined ? await readBody(info) : {};
        const key =
          info.params.pk_value !== undefined
            ? decodeURIComponent(String(info.params.pk_value))
            : String(body.pk_value ?? "");
        const locks = liveLocks(t.store, t.key);
        const lock = locks.get(key);
        const sub = t.who.kind === "member" ? t.who.sub : null;
        if (!lock || lock.holder.user_id !== sub) return { released: false };
        locks.delete(key);
        emit(t.who.workspaceId, {
          event: "row_lock_released",
          connection_id: t.connection.id,
          schema_name: t.schema,
          table_name: t.table,
          pk_value: key,
          workspace_id: t.who.workspaceId,
          entity_id: entityOf(t.connection.id, t.schema, t.table, key),
          emitted_at: new Date().toISOString(),
        });
        return { released: true };
      })
    ),

    handle(
      op.exportTableCsvApiV1TablesConnectionIdTableNameExportCsvGet,
      exportRoute("csv") as never
    ),
    handle(
      op.exportTableJsonApiV1TablesConnectionIdTableNameExportJsonGet,
      exportRoute("json") as never
    ),

    // Test controls.
    // Another member holds a row: `{ connectionId, workspaceId, table, pkValue, schema? }`.
    http.post("*/__mock/tables/hold", async ({ request }) => {
      const body = (await request.json()) as {
        connectionId: string;
        workspaceId: string;
        table: string;
        pkValue: string;
        schema?: string;
        release?: boolean;
      };
      const schema = body.schema ?? "public";
      const store = storeOf(body.connectionId);
      const locks = liveLocks(store, qualified(schema, body.table));
      const { ttl: _t, pk_value: _p, ...holder } = otherHolder;
      void _t;
      void _p;
      if (body.release) locks.delete(body.pkValue);
      else locks.set(body.pkValue, { holder, expires: Date.now() + LOCK_TTL_MS });
      emit(body.workspaceId, {
        event: body.release ? "row_lock_released" : "row_lock_claimed",
        connection_id: body.connectionId,
        schema_name: schema,
        table_name: body.table,
        pk_value: body.pkValue,
        ...(body.release ? {} : { holder: { ...holder, pk_value: body.pkValue } }),
        workspace_id: body.workspaceId,
        entity_id: entityOf(body.connectionId, schema, body.table, body.pkValue),
        emitted_at: new Date().toISOString(),
      });
      return new HttpResponse(null, { status: 204 });
    }),
    // Another member changed a row: `{ connectionId, workspaceId, table, match, set, notify? }`.
    http.post("*/__mock/tables/write", async ({ request }) => {
      const body = (await request.json()) as {
        connectionId: string;
        workspaceId: string;
        table: string;
        match: Row;
        set: Row;
        notify?: boolean;
      };
      const rows = storeOf(body.connectionId).rows.get(body.table) ?? [];
      const row = rows.find((r) => Object.entries(body.match).every(([k, v]) => same(r[k], v)));
      if (row) Object.assign(row, body.set);
      if (body.notify !== false) {
        emit(body.workspaceId, {
          event: "table_rows_changed",
          connection_id: body.connectionId,
          schema_name: "public",
          table_name: body.table,
          workspace_id: body.workspaceId,
          entity_id: entityOf(body.connectionId, "public", body.table),
          emitted_at: new Date().toISOString(),
        });
      }
      return new HttpResponse(null, { status: row ? 204 : 404 });
    }),
    // The plan's `export_max_rows`, so a small table can be split into windows.
    http.post("*/__mock/tables/export-cap", async ({ request }) => {
      exportCap = ((await request.json()) as { cap: number | null }).cap;
      return new HttpResponse(null, { status: 204 });
    }),
    // The structure changed: every write planned against the old epoch is `STALE_SCHEMA`.
    http.post("*/__mock/tables/bump-epoch", () => {
      schemaEpoch += 1;
      return new HttpResponse(null, { status: 204 });
    }),
  ];
}

/** The plan's export cap as the limits route reports it. */
export const exportCapOf = (fallback: number): number => exportCap ?? fallback;
