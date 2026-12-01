import { HttpResponse, type HttpHandler } from "msw";
import type { WorkspaceRole } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import {
  epochsOf,
  governancePolicy,
  projectedOf,
  tableListOf,
} from "#lib/testing/api/fixtures/schema.ts";
import { schemaNames, tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import type {
  ConstraintListResponse,
  TableDetailResponse,
  TableExportResponse,
} from "#lib/api/index.ts";

type ConstraintInfo = ConstraintListResponse["constraints"][number];
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { liveDetail, registry, writerFor } from "./schema-writes.ts";
import { dataOf, state } from "./state.ts";

// Phase 5 task 17, the list's reads: `GET /tables`, `/projected` and `/schema-epochs` over the
// schema fixtures, behind the same role and connection checks as the table routes. The writes,
// the diff jobs and the extensions catalogue are added with the slices that call them.

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

const coded = (status: number, code: string, extra: object = {}) =>
  HttpResponse.json(
    { code, error: code, detail: { code, message: code, ...extra }, request_id: "mock" } as never,
    { status }
  );

/** The constraints read as the server lists them, built from the detail. */
function constraintsOf(detail: TableDetailResponse): ConstraintInfo[] {
  const at = { schema_name: detail.schema, table_name: detail.name };
  const out: ConstraintInfo[] = [];
  if (detail.primary_key?.length) {
    out.push({
      ...at,
      name: `${detail.name}_pkey`,
      type: "primary_key",
      columns: detail.primary_key,
      definition_sql: `PRIMARY KEY (${detail.primary_key.join(", ")})`,
    });
  }
  for (const unique of detail.unique_constraints ?? []) {
    out.push({
      ...at,
      name: unique.name,
      type: "unique",
      columns: unique.columns,
      definition_sql: `UNIQUE (${unique.columns.join(", ")})`,
    });
  }
  for (const check of detail.check_constraints ?? []) {
    out.push({ ...at, name: check.name, type: "check", definition_sql: check.sqltext });
  }
  for (const key of detail.foreign_keys ?? []) {
    if (!key.name) continue;
    out.push({
      ...at,
      name: key.name,
      type: "foreign_key",
      columns: key.columns,
      referred_schema: key.ref_schema,
      referred_table: key.ref_table,
      referred_columns: key.ref_columns,
      on_delete: key.on_delete ?? "NO ACTION",
      on_update: key.on_update ?? "NO ACTION",
      definition_sql: `FOREIGN KEY (${key.columns.join(", ")}) REFERENCES ${key.ref_schema ?? detail.schema}.${key.ref_table}(${key.ref_columns.join(", ")}) ON DELETE ${key.on_delete ?? "NO ACTION"}`,
      deferrable: false,
      deferred: false,
    });
  }
  return out;
}

/** A plausible DDL for the detail; the console shows whatever SQL the server sends. */
function exportOf(detail: TableDetailResponse): TableExportResponse {
  const name = `${detail.schema}.${detail.name}`;
  const sql =
    detail.kind === "view"
      ? `CREATE OR REPLACE VIEW ${name} AS\n${detail.view_definition ?? "-- definition unavailable"};\n`
      : detail.kind === "materialized_view"
        ? `CREATE MATERIALIZED VIEW ${name} AS\n${detail.view_definition ?? "-- definition unavailable"}\nWITH NO DATA;\n`
        : `CREATE TABLE ${name} (\n${(detail.columns ?? [])
            .map(
              (c) =>
                `  ${c.name} ${c.data_type}${c.nullable ? "" : " NOT NULL"}${c.default ? ` DEFAULT ${c.default}` : ""}`
            )
            .concat(
              detail.primary_key?.length ? [`  PRIMARY KEY (${detail.primary_key.join(", ")})`] : []
            )
            .join(",\n")}\n);\n`;
  return {
    schema: detail.schema,
    table: detail.name,
    kind: detail.kind,
    sql,
    columns: [],
    primary_key: detail.primary_key ?? [],
    foreign_keys: [],
    indexes: [],
    check_constraints: [],
    unique_constraints: detail.unique_constraints ?? [],
    row_count_estimate: detail.row_count_estimate ?? null,
  };
}

export function schemaHandlers(h: Helpers): HttpHandler[] {
  /** A schema read: viewer and guest (schema-editor.md), a listed schema, the connection found. */
  function readFor(info: ResolverInfo): { schema: string } | Response {
    const claims = h.claimsOf(info.request);
    const workspaceId = claims?.workspace_id;
    if (!claims?.sub || !workspaceId) return h.unauthorized();
    if (!claims.sub.startsWith("guest:")) {
      const role = dataOf(workspaceId).members.find((m) => m.user_id === claims.sub)?.role;
      if (!role || ROLE_RANK[role] < ROLE_RANK["viewer" satisfies WorkspaceRole]) {
        return h.unauthorized();
      }
    }
    const connection = state.connections.find(
      (c) => c.id === info.params.connection_id && c.workspace_id === workspaceId
    );
    if (!connection) return coded(404, "CONNECTION_NOT_FOUND");
    const url = new URL(info.request.url);
    if (state.failing.has(url.pathname)) return coded(503, "DATABASE_UNAVAILABLE");
    const schema = url.searchParams.get("schema_name") ?? "public";
    if (!(schemaNames as readonly string[]).includes(schema)) return coded(404, "SCHEMA_NOT_FOUND");
    return { schema };
  }

  /** A per-table read: the schema read checks, then the table in that schema. */
  function tableFor(info: ResolverInfo): TableDetailResponse | Response {
    const t = readFor(info);
    if (t instanceof Response) return t;
    const table =
      new URL(info.request.url).searchParams.get("table_name") ?? info.params.table_name;
    const id = String(info.params.connection_id);
    const detail = typeof table === "string" ? liveDetail(id, t.schema, table) : undefined;
    return detail ?? coded(404, "TABLE_NOT_FOUND");
  }

  /** A write's caller and body, the Permission Guard first (schema-editor.md). */
  async function writeOf(info: ResolverInfo) {
    const caller = writerFor(info, h.claimsOf, h.unauthorized);
    if (caller instanceof Response) return caller;
    const body = (await info.request.json()) as Record<string, unknown>;
    const schema = typeof body.schema_name === "string" ? body.schema_name : "public";
    return { caller, body, schema };
  }

  const columnSql = (c: Record<string, unknown>) =>
    `${String(c.name)} ${String(c.data_type)}${c.vector_dimensions ? `(${String(c.vector_dimensions)})` : ""}${c.nullable === false ? " NOT NULL" : ""}${c.default ? ` DEFAULT ${String(c.default)}` : ""}`;

  return [
    // The connection's effective policy: only security-sensitive changes wait for review here, so
    // an editor can apply a destructive change after confirming it.
    handle(
      op.getMigrationGovernancePolicyApiV1MigrationsConnectionIdGovernancePolicyGet,
      (info) => {
        const claims = h.claimsOf(info.request);
        if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
        const effective = {
          ...governancePolicy,
          workspace_id: claims.workspace_id,
          review_required_risk_levels: ["security_sensitive"],
        };
        return {
          policy: null,
          effective_policy: effective,
          requested_scope: {
            scope_kind: "connection" as const,
            connection_id: String(info.params.connection_id),
            workspace_id: claims.workspace_id,
          },
        };
      }
    ),
    handle(op.addColumnApiV1SchemaConnectionIdColumnsPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(w.body.table_name);
      const column = (w.body.column ?? {}) as Record<string, unknown>;
      if (!liveDetail(w.caller.connectionId, w.schema, table)) return coded(404, "TABLE_NOT_FOUND");
      const nullable = column.nullable !== false;
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "column_added",
        sql: [`ALTER TABLE ${w.schema}.${table} ADD COLUMN ${columnSql(column)};`],
        risk: nullable || column.default ? "normal" : "risky",
        reasons: nullable ? ["adds a nullable column"] : ["adds a NOT NULL column"],
        apply: (d) => ({
          ...d,
          columns: [
            ...(d.columns ?? []),
            {
              name: String(column.name),
              data_type: column.vector_dimensions
                ? `vector(${String(column.vector_dimensions)})`
                : String(column.data_type),
              nullable,
              default: typeof column.default === "string" ? column.default : null,
              comment: typeof column.comment === "string" ? column.comment : null,
              is_primary_key: false,
              is_updatable: true,
              is_array: String(column.data_type).endsWith("[]"),
              type_kind: "base",
            },
          ],
        }),
      });
    }),
    handle(
      op.alterColumnAtomicApiV1SchemaConnectionIdTablesTableNameColumnsColumnNamePut,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        if (
          w.body.table_name !== info.params.table_name ||
          w.body.column_name !== info.params.column_name
        ) {
          return coded(400, "BODY_PATH_MISMATCH");
        }
        const table = String(w.body.table_name);
        const name = String(w.body.column_name);
        const b = w.body;
        const sql: string[] = [];
        if (b.new_type)
          sql.push(
            `ALTER TABLE ${w.schema}.${table} ALTER COLUMN ${name} TYPE ${String(b.new_type)};`
          );
        if (typeof b.set_nullable === "boolean")
          sql.push(
            `ALTER TABLE ${w.schema}.${table} ALTER COLUMN ${name} ${b.set_nullable ? "DROP" : "SET"} NOT NULL;`
          );
        if (b.set_default)
          sql.push(
            `ALTER TABLE ${w.schema}.${table} ALTER COLUMN ${name} SET DEFAULT ${String(b.set_default)};`
          );
        if (b.drop_default)
          sql.push(`ALTER TABLE ${w.schema}.${table} ALTER COLUMN ${name} DROP DEFAULT;`);
        if (b.new_name)
          sql.push(
            `ALTER TABLE ${w.schema}.${table} RENAME COLUMN ${name} TO ${String(b.new_name)};`
          );
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "column_altered",
          sql,
          risk: b.new_type || b.set_nullable === false ? "risky" : "normal",
          reasons: b.new_type ? ["rewrites the table to change the type"] : [],
          apply: (d) => ({
            ...d,
            columns: (d.columns ?? []).map((c) =>
              c.name !== name
                ? c
                : {
                    ...c,
                    name: typeof b.new_name === "string" ? b.new_name : c.name,
                    data_type: typeof b.new_type === "string" ? b.new_type : c.data_type,
                    nullable: typeof b.set_nullable === "boolean" ? b.set_nullable : c.nullable,
                    default: b.drop_default
                      ? null
                      : typeof b.set_default === "string"
                        ? b.set_default
                        : c.default,
                  }
            ),
          }),
        });
      }
    ),
    handle(op.dropColumnApiV1SchemaConnectionIdColumnsDelete, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(w.body.table_name);
      const name = String(w.body.column_name);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "column_dropped",
        sql: [
          `ALTER TABLE ${w.schema}.${table} DROP COLUMN ${name}${w.body.cascade ? " CASCADE" : ""};`,
        ],
        risk: "destructive",
        reasons: ["drops a column and every value in it"],
        apply: (d) => ({ ...d, columns: (d.columns ?? []).filter((c) => c.name !== name) }),
      });
    }),
    handle(
      op.setColumnCommentApiV1SchemaConnectionIdTablesTableNameColumnsColumnNameCommentPut,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        const table = String(info.params.table_name);
        const name = String(info.params.column_name);
        const comment = typeof w.body.comment === "string" ? w.body.comment : null;
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "column_comment_set",
          sql: [
            `COMMENT ON COLUMN ${w.schema}.${table}.${name} IS ${comment ? `'${comment}'` : "NULL"};`,
          ],
          risk: "safe",
          reasons: [],
          apply: (d) => ({
            ...d,
            columns: (d.columns ?? []).map((c) => (c.name === name ? { ...c, comment } : c)),
          }),
        });
      }
    ),
    handle(op.listConstraintsApiV1SchemaConnectionIdConstraintsGet, (info) => {
      const detail = tableFor(info);
      return detail instanceof Response ? detail : { constraints: constraintsOf(detail) };
    }),
    handle(
      op.listReferencingForeignKeysApiV1SchemaConnectionIdTablesTableNameReferencingForeignKeysGet,
      (info) => {
        const detail = tableFor(info);
        if (detail instanceof Response) return detail;
        const incoming = Object.values(tableDetails).flatMap((other) =>
          (other.foreign_keys ?? [])
            .filter(
              (k) => k.ref_table === detail.name && (k.ref_schema ?? other.schema) === detail.schema
            )
            .map((k) => ({
              name: k.name,
              referencing_schema: other.schema,
              referencing_table: other.name,
              referencing_columns: k.columns,
              referred_columns: k.ref_columns,
              on_delete: k.on_delete ?? "NO ACTION",
              on_update: k.on_update ?? "NO ACTION",
            }))
        );
        return { referencing_foreign_keys: incoming, total: incoming.length };
      }
    ),
    handle(op.exportTableStructureApiV1SchemaConnectionIdTablesTableNameExportGet, (info) => {
      const detail = tableFor(info);
      return detail instanceof Response ? detail : exportOf(detail);
    }),
    handle(op.listTablesApiV1SchemaConnectionIdTablesGet, (info) => {
      const t = readFor(info);
      return t instanceof Response ? t : tableListOf(t.schema);
    }),
    handle(op.getProjectedSchemaApiV1SchemaConnectionIdProjectedGet, (info) => {
      const t = readFor(info);
      return t instanceof Response ? t : projectedOf(t.schema);
    }),
    handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, (info) => {
      const t = readFor(info);
      return t instanceof Response ? t : epochsOf(t.schema);
    }),
  ];
}
