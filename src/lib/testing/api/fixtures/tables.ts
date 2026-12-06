import type {
  ColumnInfo,
  DataTableItem,
  DisplayColumnsMap,
  EnumListResponse,
  ForeignKeyInfo,
  LockHolder,
  PrimaryKeyResponse,
  SensitiveColumnsMap,
  TableDetailResponse,
} from "#lib/api/generated/types.gen.ts";
import { readWriteConnection } from "./connections";

// The table editor's fixtures (Phase 4 task 14), typed by the generated types so a contract
// change breaks them at `pnpm check`. Values are in the wire encoding (tables.md, "Value
// encoding"): `bigint` and `numeric` as strings, `bytea` as base64, `timestamptz` in UTC.

export const CONNECTION_ID = readWriteConnection.id;
export const SCHEMA_EPOCH = 7;
/** The `big` table's size: rows are made from the offset, never stored (C28). */
export const BIG_TOTAL = 100_000;

/**
 * `extensions` is a schema many hosted databases have; its name is also the connection's
 * Extensions page, so the Schema URLs must keep the two apart (D1).
 */
export const schemaNames = ["public", "sales", "commerce", "Weird-Schema", "extensions"] as const;

/** A column with the defaults the schema declares, so each fixture names only what it changes. */
export function column(
  name: string,
  dataType: string,
  extra: Partial<ColumnInfo> = {}
): ColumnInfo {
  return {
    name,
    data_type: dataType,
    default: null,
    nullable: true,
    is_primary_key: false,
    is_updatable: true,
    is_array: false,
    type_kind: "base",
    ...extra,
  };
}

const key = (name: string, dataType: string, extra: Partial<ColumnInfo> = {}) =>
  column(name, dataType, { nullable: false, is_primary_key: true, ...extra });

export interface TableSpec {
  schema?: string;
  kind?: TableDetailResponse["kind"];
  columns: ColumnInfo[];
  foreignKeys?: ForeignKeyInfo[];
  checks?: TableDetailResponse["check_constraints"];
  displayColumn?: string | null;
  tableEpoch?: number | null;
  rowEstimate?: number | null;
  /** The Phase 5 detail fields: indexes, keys, security, triggers, kind details. */
  extra?: Partial<TableDetailResponse>;
}

/** A table's detail from its spec; the e2e mock builds a created table with it too. */
export function detailOf(name: string, spec: TableSpec): TableDetailResponse {
  const schema = spec.schema ?? "public";
  const epochs =
    spec.tableEpoch === null
      ? []
      : [
          {
            epoch: spec.tableEpoch ?? 3,
            object_name: name,
            object_type: "table" as const,
            schema_name: schema,
            table_name: name,
          },
        ];
  return {
    name,
    schema,
    kind: spec.kind ?? "table",
    columns: spec.columns,
    primary_key: spec.columns.filter((c) => c.is_primary_key).map((c) => c.name),
    foreign_keys: spec.foreignKeys ?? [],
    check_constraints: spec.checks ?? [],
    unique_constraints: [],
    indexes: [],
    display_column: spec.displayColumn ?? null,
    row_count_estimate: spec.rowEstimate ?? null,
    object_schema_epochs: epochs,
    pending_schema_changes: [],
    schema_epoch: SCHEMA_EPOCH,
    schema_epochs: {
      schema_epoch: SCHEMA_EPOCH,
      schema_name: schema,
      table_name: name,
      object_schema_epochs: epochs,
    },
    projected_stale_schema_decision: {
      contract: "projected_stale_schema_decision.v1",
      current_schema_epoch: SCHEMA_EPOCH,
      decision: "fresh_live_schema",
      projection_complete: true,
      projection_confidence: "complete",
      stale_relative_to_live: false,
      valid_against_pending_projection: true,
    },
    rls: { enabled: false, forced: false, known: true },
    policies: [],
    policy_count: 0,
    grants: [],
    grants_known: true,
    triggers: [],
    triggers_known: true,
    comment: null,
    owning_extension: null,
    is_partitioned: false,
    partition_of: null,
    view_definition: null,
    ...spec.extra,
  };
}

const specs: Record<string, TableSpec> = {
  users: {
    columns: [
      key("id", "bigint", { identity: "by_default" }),
      column("email", "text", { nullable: false }),
      column("ssn", "text"),
      column("status", "user_status", {
        type_kind: "enum",
        default: "'active'::user_status",
        nullable: false,
      }),
      column("age", "integer"),
      column("score", "numeric", { numeric_precision: 5, numeric_scale: 2 }),
      column("profile", "jsonb"),
      column("avatar", "bytea"),
      column("created_at", "timestamp with time zone", { default: "now()", nullable: false }),
      column("email_upper", "text", {
        generated: "stored",
        generation_expression: "upper(email)",
        is_updatable: false,
      }),
    ],
    checks: [{ name: "age_not_negative", sqltext: "CHECK ((age >= 0))" }],
    displayColumn: "email",
    rowEstimate: 3,
    extra: {
      comment: "People who can sign in.",
      unique_constraints: [{ name: "users_email_key", columns: ["email"] }],
      indexes: [
        { name: "users_pkey", columns: ["id"], unique: true, method: "btree" },
        { name: "users_email_key", columns: ["email"], unique: true, method: "btree" },
        {
          name: "users_active_idx",
          columns: ["created_at"],
          unique: false,
          method: "btree",
          partial: true,
          predicate: "(status = 'active'::user_status)",
        },
      ],
      rls: { enabled: true, forced: false, known: true },
      policy_count: 2,
      policies: [
        {
          name: "own_rows",
          command: "SELECT",
          permissive: "PERMISSIVE",
          roles: ["authenticated"],
          using: "(id = auth.uid())",
          with_check: null,
          editable_visual: true,
          source: "visual_editor",
          policy_ast: {
            name: "own_rows",
            command: "SELECT",
            mode: "PERMISSIVE",
            roles: ["authenticated"],
            using: {
              operator: "=",
              left: { kind: "column", column: "id" },
              right: { kind: "auth_uid" },
            },
          },
        },
        {
          name: "admins_all",
          command: "ALL",
          permissive: "PERMISSIVE",
          roles: [],
          using: "(current_setting('app.role') = 'admin')",
          with_check: null,
          editable_visual: false,
          source: "database",
        },
      ],
      grants: [
        { grantee: "app_owner", privilege: "SELECT", is_grantable: true },
        { grantee: "authenticated", privilege: "SELECT", is_grantable: false },
        { grantee: "reporting", privilege: "MAINTAIN", is_grantable: false },
      ],
    },
  },
  orders: {
    columns: [
      key("id", "bigint", { identity: "always" }),
      column("user_id", "bigint", { nullable: false }),
      column("total", "numeric", { numeric_precision: 12, numeric_scale: 2, nullable: false }),
      column("status", "text", { nullable: false, default: "'open'::text" }),
    ],
    foreignKeys: [
      {
        name: "orders_user_fk",
        columns: ["user_id"],
        ref_columns: ["id"],
        ref_schema: "public",
        ref_table: "users",
        on_delete: "CASCADE",
        on_update: "NO ACTION",
      },
    ],
    rowEstimate: 48_210,
    extra: {
      indexes: [
        { name: "orders_pkey", columns: ["id"], unique: true, method: "btree" },
        {
          name: "orders_lower_status_idx",
          columns: [],
          unique: false,
          method: "btree",
          is_expression: true,
          expression: "lower(status)",
        },
        {
          name: "orders_open_idx",
          columns: ["user_id"],
          unique: false,
          method: "btree",
          partial: true,
          predicate: "(status = 'open'::text)",
        },
      ],
    },
  },
  employees: {
    columns: [key("id", "bigint"), column("name", "text"), column("manager_id", "bigint")],
    foreignKeys: [
      {
        name: "employees_manager_fk",
        columns: ["manager_id"],
        ref_columns: ["id"],
        ref_schema: "public",
        ref_table: "employees",
        on_delete: "SET NULL",
        on_update: "NO ACTION",
      },
    ],
    rowEstimate: 312,
    extra: { comment: "Each row names its manager." },
  },
  audit_log: {
    columns: [
      key("id", "bigint"),
      column("action", "text", { nullable: false }),
      column("updated_at", "timestamp with time zone"),
    ],
    rowEstimate: 91_442,
    extra: {
      triggers: [
        {
          name: "audit_log_touch",
          timing: "BEFORE",
          events: ["UPDATE"],
          level: "ROW",
          update_columns: ["action"],
          when_expression: "(OLD.action IS DISTINCT FROM NEW.action)",
          function_binding: "public.set_updated_at()",
          enable_state: "origin",
        },
        {
          name: "audit_log_notify",
          timing: "AFTER",
          events: ["INSERT", "DELETE"],
          level: "STATEMENT",
          update_columns: [],
          when_expression: null,
          function_binding: "public.notify_audit()",
          enable_state: "disabled",
        },
      ],
    },
  },
  spatial_ref_sys: {
    columns: [key("srid", "integer"), column("auth_name", "varchar"), column("srtext", "varchar")],
    rowEstimate: 8_500,
    extra: { owning_extension: "postgis", comment: "Owned by postgis." },
  },
  daily_totals: {
    kind: "materialized_view",
    columns: [
      column("day", "date", { is_updatable: false }),
      column("total", "numeric", { is_updatable: false }),
    ],
    rowEstimate: 365,
    extra: {
      view_definition:
        "SELECT date_trunc('day', created_at)::date AS day, sum(total) AS total FROM orders GROUP BY 1",
    },
  },
  // A table named like the Schema section's Types page, so its URL must stay apart (D1).
  types: {
    columns: [key("id", "bigint"), column("label", "text", { nullable: false })],
    rowEstimate: 14,
  },
  legacy: {
    columns: [column("id", "bigint"), column("payload", "text")],
    rowEstimate: null,
    extra: {
      rls: { enabled: false, forced: false, known: false },
      grants_known: false,
      triggers_known: false,
    },
  },
  measurements: {
    columns: [
      key("id", "bigint"),
      column("taken_at", "timestamp with time zone"),
      column("value", "double precision"),
    ],
    rowEstimate: 2_400_000,
    extra: { is_partitioned: true },
  },
  line_items: {
    columns: [
      key("order_id", "bigint"),
      key("sku", "text"),
      column("buyer_id", "bigint"),
      column("qty", "integer", { nullable: false }),
    ],
    foreignKeys: [
      {
        name: "line_items_buyer_fk",
        columns: ["buyer_id"],
        ref_columns: ["id"],
        ref_schema: "public",
        ref_table: "users",
      },
    ],
    checks: [{ name: "qty_positive", sqltext: "CHECK ((qty > 0))" }],
    rowEstimate: 2,
  },
  events: {
    columns: [
      column("id", "bigint"),
      column("during", "tstzrange", { type_kind: "range" }),
      column("note", "text"),
    ],
    tableEpoch: null,
    rowEstimate: -1,
  },
  accounts: {
    columns: [key("account_no", "text"), column("holder", "text")],
    rowEstimate: 1,
  },
  active_users: {
    kind: "view",
    columns: [
      column("id", "bigint", { is_updatable: false }),
      column("email", "text", { is_updatable: false }),
    ],
    rowEstimate: null,
    extra: {
      view_definition: "SELECT id, email FROM users WHERE status = 'active'::user_status",
      triggers: [
        {
          name: "active_users_insert",
          timing: "INSTEAD OF",
          events: ["INSERT"],
          level: "ROW",
          update_columns: [],
          when_expression: null,
          function_binding: "public.insert_active_user()",
          enable_state: "origin",
        },
      ],
    },
  },
  big: {
    columns: [key("id", "bigint"), column("label", "text")],
    rowEstimate: BIG_TOTAL,
  },
  remote_orders: {
    columns: [column("id", "bigint"), column("total", "numeric")],
    rowEstimate: null,
  },
  invoices: {
    schema: "sales",
    columns: [key("id", "uuid"), column("amount", "numeric", { nullable: false })],
    rowEstimate: 0,
  },
};

export const tableDetails: Record<string, TableDetailResponse> = Object.fromEntries(
  Object.entries(specs).map(([name, spec]) => [name, detailOf(name, spec)])
);

/** The list as `GET /tables/{id}` answers it, per schema. */
export const tableLists: Record<string, DataTableItem[]> = {
  public: [
    item("users", "BASE TABLE", "48 kB", 3, specs.users.columns.length),
    item("line_items", "BASE TABLE", "16 kB", 2, 4),
    item("events", "BASE TABLE", null, -1, 3),
    item("accounts", "BASE TABLE", "8192 bytes", 1, 2),
    item("active_users", "VIEW", null, null, 2),
    item("big", "BASE TABLE", "6 MB", BIG_TOTAL, 2),
    item("remote_orders", "FOREIGN", null, null, 2),
    item("Order-Items", "BASE TABLE", "8192 bytes", 4, 3),
  ],
  sales: [item("invoices", "BASE TABLE", "8192 bytes", 0, 2)],
  "Weird-Schema": [],
};

function item(
  table_name: string,
  table_type: DataTableItem["table_type"],
  size: string | null,
  row_estimate: number | null,
  column_count: number
): DataTableItem {
  return { table_name, table_type, size, row_estimate, column_count };
}

export const enumsBySchema: Record<string, EnumListResponse> = {
  public: {
    enums: [{ name: "user_status", schema: "public", values: ["active", "suspended", "invited"] }],
    total: 1,
  },
  sales: { enums: [], total: 0 },
};

/** Masked columns, keyed `schema.table` as the route answers. */
export const sensitiveColumns: SensitiveColumnsMap = {
  connection_id: CONNECTION_ID,
  sensitive_columns: { "public.users": ["ssn"], "public.accounts": ["account_no"] },
};

export const displayColumns: DisplayColumnsMap = {
  connection_id: CONNECTION_ID,
  display_columns: { "public.users": "email" },
};

/** `GET .../pk` for a table, derived from its detail so the two never disagree. */
export function primaryKeyOf(name: string): PrimaryKeyResponse {
  const detail = tableDetails[name];
  const pk = detail.primary_key ?? [];
  const epochs = detail.object_schema_epochs;
  return {
    columns: (detail.columns ?? []).map((c) => c.name),
    pk_columns: pk,
    pk_column: pk.length === 1 ? pk[0] : null,
    display_column: detail.display_column ?? null,
    object_schema_epochs: epochs,
    pending_schema_changes: detail.pending_schema_changes,
    schema_epoch: SCHEMA_EPOCH,
    schema_epochs: {
      schema_epoch: SCHEMA_EPOCH,
      schema_name: detail.schema,
      table_name: name,
      object_schema_epochs: epochs,
    },
  };
}

export const MASK = "••••••";

/**
 * Rows as stored, before masking. `readRows()` masks them as the server does on every read, so the
 * mock can unmask a column and show what it held.
 */
export const tableRows: Record<string, Record<string, unknown>[]> = {
  users: [
    {
      id: "1",
      email: "ada@example.com",
      ssn: "111-11-1111",
      status: "active",
      age: 36,
      score: "98.50",
      profile: { theme: "dark" },
      avatar: "3q2+7w==",
      created_at: "2026-03-04T03:06:07.123000+00:00",
      email_upper: "ADA@EXAMPLE.COM",
    },
    {
      id: "9007199254740993",
      email: "grace@example.com",
      ssn: "222-22-2222",
      status: "suspended",
      age: null,
      score: null,
      profile: null,
      avatar: null,
      created_at: "2026-03-05T10:00:00+00:00",
      email_upper: "GRACE@EXAMPLE.COM",
    },
    {
      id: "3",
      email: "linus@example.com",
      ssn: "333-33-3333",
      status: "invited",
      age: 54,
      score: "12.00",
      profile: [1, 2],
      avatar: null,
      created_at: "2026-03-06T08:30:00+00:00",
      email_upper: "LINUS@EXAMPLE.COM",
    },
  ],
  line_items: [
    { order_id: "10", sku: "A/1", buyer_id: "1", qty: 2 },
    { order_id: "10", sku: "B-2", buyer_id: "3", qty: 1 },
  ],
  events: [
    { id: "1", during: "[2026-01-01 00:00:00+00,2026-01-02 00:00:00+00)", note: "launch" },
    { id: "1", during: "empty", note: "duplicate id" },
  ],
  accounts: [{ account_no: "ACC/0001", holder: "Ada" }],
  active_users: [{ id: "1", email: "ada@example.com" }],
  remote_orders: [{ id: "1", total: "10.00" }],
  invoices: [],
};

/** The rows of a table as `rows/query` answers them, sensitive columns masked. */
export function readRows(table: string, schema = "public"): Record<string, unknown>[] {
  const masked = sensitiveColumns.sensitive_columns[`${schema}.${table}`] ?? [];
  return (tableRows[table] ?? []).map((row) =>
    Object.fromEntries(Object.entries(row).map(([k, v]) => [k, masked.includes(k) ? MASK : v]))
  );
}

/** Row `index` of `big`, made on demand so 100,000 rows are never held (C28). */
export function bigRow(index: number): Record<string, unknown> {
  return { id: String(index + 1), label: `Row ${index + 1}` };
}

/** The server's lock key for a row of a single-column key (tables.md, "Lock keys"). */
export const lockKeyOf = (table: string, pk: Record<string, unknown>): string | null => {
  const cols = tableDetails[table]?.primary_key ?? [];
  if (cols.length === 0) return null;
  if (cols.some((c) => sensitiveColumns.sensitive_columns[`public.${table}`]?.includes(c)))
    return null;
  if (cols.length === 1) return String(pk[cols[0]]);
  // Python's `json.dumps` default spacing, as the server writes a composite key.
  return `[${cols.map((c) => JSON.stringify(String(pk[c]))).join(", ")}]`;
};

export const otherHolder: LockHolder = {
  user_id: "77777777-7777-4777-8777-777777777777",
  user_email: "grace@example.com",
  claimed_at: "2026-03-07T09:00:00Z",
  pk_value: "3",
  ttl: 24,
};
