import { HttpResponse, type HttpHandler } from "msw";
import type { WorkspaceRole } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import {
  accessMatrixBySchema,
  constraintsOf,
  epochsOf,
  exportOf,
  governancePolicy,
  indexMethods,
  policyCapabilities,
  projectedOf,
  projectedTableOf,
  referencingOf,
  snapshotOf,
  roles,
  tableListOf,
  triggerFunctions,
} from "#lib/testing/api/fixtures/schema.ts";
import { column as columnInfo, detailOf, schemaNames } from "#lib/testing/api/fixtures/tables.ts";
import type {
  CreateTableBody,
  DiffJobResponse,
  DiffResult,
  PolicyDefinition,
  TableDetailResponse,
} from "#lib/api/index.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { driftOf, explicitPolicy } from "./governance-policy.ts";
import {
  addTable,
  epochOf,
  extensionsOf,
  liveDetail,
  liveTables,
  registry,
  sequencesOf,
  tableOfIndex,
  typesOf,
  writerFor,
} from "./schema-writes.ts";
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

export function schemaHandlers(h: Helpers): HttpHandler[] {
  /** A diff on this connection: any member (the read routes' rule), the connection found. */
  function diffReadFor(info: ResolverInfo): { connectionId: string; name: string } | Response {
    const claims = h.claimsOf(info.request);
    const workspaceId = claims?.workspace_id;
    if (!claims?.sub || !workspaceId) return h.unauthorized();
    const connection = state.connections.find(
      (c) => c.id === info.params.connection_id && c.workspace_id === workspaceId
    );
    if (!connection) return coded(404, "CONNECTION_NOT_FOUND");
    return { connectionId: connection.id, name: connection.name };
  }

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
        const connectionId = String(info.params.connection_id);
        const base = {
          ...governancePolicy,
          workspace_id: claims.workspace_id,
          review_required_risk_levels: ["security_sensitive"],
        };
        const stored = explicitPolicy(connectionId);
        // An explicit field the connection set wins; one it left null inherits the workspace
        // default, so the effective policy never reads null where the workspace sets a value.
        const effective = { ...base };
        if (stored) {
          for (const [key, value] of Object.entries(stored)) {
            if (value !== null && value !== undefined) {
              (effective as Record<string, unknown>)[key] = value;
            }
          }
        }
        return {
          policy: stored,
          effective_policy: effective,
          requested_scope: {
            scope_kind: "connection" as const,
            connection_id: connectionId,
            workspace_id: claims.workspace_id,
          },
          // The drift block a test put (Phase 6 tasks 53 and 54); absent unless set.
          drift: driftOf(connectionId) ?? undefined,
        };
      }
    ),
    handle(op.listIndexMethodsApiV1SchemaIndexMethodsGet, () => structuredClone(indexMethods)),
    handle(op.enableApiV1ExtensionsConnectionIdEnablePost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const name = String(w.body.name);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: `extension:${name}`,
        kind: "extension_installed",
        sql: [`CREATE EXTENSION IF NOT EXISTS ${name} SCHEMA ${w.schema};`],
        risk: "risky",
        reasons: ["adds the extension's types and functions to the database"],
        confirm: true,
        apply: (d) => d,
        onApply: () => {
          const entry = extensionsOf(w.caller.connectionId).find((e) => e.name === name);
          if (entry) {
            entry.installed = true;
            entry.installed_version = entry.default_version ?? null;
          }
        },
      });
    }),
    handle(op.disableApiV1ExtensionsConnectionIdExtensionNameDelete, async (info) => {
      if (new URL(info.request.url).search) return coded(400, "OPTIONS_MOVED_TO_BODY");
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const name = String(info.params.extension_name);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: `extension:${name}`,
        kind: "extension_uninstalled",
        sql: [`DROP EXTENSION ${name}${w.body.cascade ? " CASCADE" : ""};`],
        risk: "destructive",
        reasons: ["drops the extension's types and functions"],
        apply: (d) => d,
        onApply: () => {
          const entry = extensionsOf(w.caller.connectionId).find((e) => e.name === name);
          if (entry) {
            entry.installed = false;
            entry.installed_version = null;
          }
        },
      });
    }),
    handle(op.createSequenceApiV1SchemaConnectionIdSequencesPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const b = w.body;
      const name = String(b.name);
      const dataType = typeof b.data_type === "string" ? b.data_type : "bigint";
      const max =
        { smallint: "32767", integer: "2147483647", bigint: "9223372036854775807" }[dataType] ??
        "9223372036854775807";
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: name,
        kind: "sequence_created",
        sql: [
          `CREATE SEQUENCE ${w.schema}.${name} AS ${dataType}${b.increment ? ` INCREMENT ${String(b.increment)}` : ""}${b.start_value ? ` START ${String(b.start_value)}` : ""};`,
        ],
        risk: "safe",
        reasons: [],
        apply: (d) => d,
        onApply: () =>
          sequencesOf(w.caller.connectionId, w.schema).push({
            name,
            schema_name: w.schema,
            data_type: dataType,
            start: String(b.start_value ?? "1"),
            increment: String(b.increment ?? "1"),
            min_value: String(b.min_value ?? "1"),
            max_value: String(b.max_value ?? max),
            cycle: b.cycle === true,
          }),
      });
    }),
    handle(op.alterSequenceApiV1SchemaConnectionIdSequencesSequenceNamePatch, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const schema = new URL(info.request.url).searchParams.get("schema_name") ?? "public";
      const name = String(info.params.sequence_name);
      const b = w.body;
      const parts = [
        b.restart ? `RESTART WITH ${String(b.restart)}` : "",
        b.increment ? `INCREMENT BY ${String(b.increment)}` : "",
        b.min_value ? `MINVALUE ${String(b.min_value)}` : "",
        b.max_value ? `MAXVALUE ${String(b.max_value)}` : "",
        typeof b.cycle === "boolean" ? (b.cycle ? "CYCLE" : "NO CYCLE") : "",
      ].filter(Boolean);
      return registry(w.caller, w.body, {
        schema,
        table: name,
        kind: "sequence_altered",
        sql: [`ALTER SEQUENCE ${schema}.${name} ${parts.join(" ")};`],
        risk: b.restart ? "risky" : "normal",
        reasons: b.restart ? ["new values may repeat ones already used"] : [],
        apply: (d) => d,
        onApply: () => {
          const seq = sequencesOf(w.caller.connectionId, schema).find((x) => x.name === name);
          if (!seq) return;
          if (b.increment) seq.increment = String(b.increment);
          if (b.min_value) seq.min_value = String(b.min_value);
          if (b.max_value) seq.max_value = String(b.max_value);
          if (typeof b.cycle === "boolean") seq.cycle = b.cycle;
        },
      });
    }),
    handle(op.dropSequenceApiV1SchemaConnectionIdSequencesSequenceNameDelete, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const name = String(info.params.sequence_name);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: name,
        kind: "sequence_dropped",
        sql: [`DROP SEQUENCE ${w.schema}.${name}${w.body.cascade ? " CASCADE" : ""};`],
        risk: "destructive",
        reasons: ["columns that draw from it lose their default"],
        apply: (d) => d,
        onApply: () => {
          const list = sequencesOf(w.caller.connectionId, w.schema);
          list.splice(
            list.findIndex((x) => x.name === name),
            1
          );
        },
      });
    }),
    handle(op.createEnumApiV1SchemaConnectionIdEnumsPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const name = String(w.body.name);
      const values = (w.body.values as string[]) ?? [];
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: name,
        kind: "enum_created",
        sql: [
          `CREATE TYPE ${w.schema}.${name} AS ENUM (${values.map((v) => `'${v}'`).join(", ")});`,
        ],
        risk: "safe",
        reasons: [],
        apply: (d) => d,
        onApply: () =>
          typesOf(w.caller.connectionId, w.schema).push({
            schema: w.schema,
            name,
            kind: "enum",
            values,
          }),
      });
    }),
    handle(op.addEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const name = String(info.params.enum_name);
      const value = String(w.body.value);
      const after = typeof w.body.after === "string" ? w.body.after : null;
      const before = typeof w.body.before === "string" ? w.body.before : null;
      if (after && before) return coded(422, "VALIDATION_ERROR");
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: name,
        kind: "enum_value_added",
        sql: [
          `ALTER TYPE ${w.schema}.${name} ADD VALUE '${value}'${after ? ` AFTER '${after}'` : before ? ` BEFORE '${before}'` : ""};`,
        ],
        risk: "normal",
        reasons: [],
        apply: (d) => d,
        onApply: () => {
          const type = typesOf(w.caller.connectionId, w.schema).find((t) => t.name === name);
          if (!type?.values) return;
          const at = after
            ? type.values.indexOf(after) + 1
            : before
              ? type.values.indexOf(before)
              : type.values.length;
          type.values.splice(at, 0, value);
        },
      });
    }),
    handle(op.renameEnumValueApiV1SchemaConnectionIdEnumsEnumNameValuesPatch, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const name = String(info.params.enum_name);
      const from = String(w.body.old_value);
      const to = String(w.body.new_value);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: name,
        kind: "enum_value_renamed",
        sql: [`ALTER TYPE ${w.schema}.${name} RENAME VALUE '${from}' TO '${to}';`],
        risk: "risky",
        reasons: ["code that compares with the old value stops matching"],
        apply: (d) => d,
        onApply: () => {
          const type = typesOf(w.caller.connectionId, w.schema).find((t) => t.name === name);
          if (type?.values) type.values = type.values.map((v) => (v === from ? to : v));
        },
      });
    }),
    handle(op.dropEnumApiV1SchemaConnectionIdEnumsEnumNameDelete, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const name = String(info.params.enum_name);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: name,
        kind: "enum_dropped",
        sql: [`DROP TYPE ${w.schema}.${name}${w.body.cascade ? " CASCADE" : ""};`],
        risk: "destructive",
        reasons: ["columns of this type stop working"],
        apply: (d) => d,
        onApply: () => {
          const list = typesOf(w.caller.connectionId, w.schema);
          list.splice(
            list.findIndex((t) => t.name === name),
            1
          );
        },
      });
    }),
    handle(op.listRolesApiV1SchemaConnectionIdRolesGet, (info) => {
      const claims = h.claimsOf(info.request);
      if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
      return structuredClone(roles);
    }),
    ...(
      [
        ["grant", op.grantPrivilegeApiV1SchemaConnectionIdGrantsPost],
        ["revoke", op.revokePrivilegeApiV1SchemaConnectionIdGrantsDelete],
      ] as const
    ).map(([verb, route]) =>
      handle(route, async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        const table = String(w.body.table);
        const grantee = String(w.body.grantee);
        const privilege = String(w.body.privilege);
        if (!roles.roles.some((r) => r.name === grantee)) {
          return HttpResponse.json(
            {
              code: "GRANTEE_ROLE_NOT_FOUND",
              error: `Role "${grantee}" does not exist on this connection.`,
              detail: {
                code: "GRANTEE_ROLE_NOT_FOUND",
                message: `Role "${grantee}" does not exist on this connection.`,
              },
              request_id: "mock",
            } as never,
            { status: 400 }
          );
        }
        const exposes = roles.roles.find((r) => r.name === grantee)?.is_data_api_role === true;
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: verb === "grant" ? "grant_added" : "grant_revoked",
          sql: [
            verb === "grant"
              ? `GRANT ${privilege} ON ${w.schema}.${table} TO ${grantee}${w.body.with_grant_option ? " WITH GRANT OPTION" : ""};`
              : `REVOKE ${privilege} ON ${w.schema}.${table} FROM ${grantee};`,
          ],
          risk: exposes && verb === "grant" ? "security_sensitive" : "normal",
          reasons: exposes ? ["exposes the table through the public data API"] : [],
          apply: (d) => ({
            ...d,
            grants:
              verb === "grant"
                ? [
                    ...(d.grants ?? []),
                    {
                      grantee,
                      privilege: privilege as "SELECT",
                      is_grantable: w.body.with_grant_option === true,
                    },
                  ]
                : (d.grants ?? []).filter(
                    (g) => !(g.grantee === grantee && g.privilege === privilege)
                  ),
          }),
        });
      })
    ),
    handle(op.listTriggerFunctionsApiV1SchemaConnectionIdTriggerFunctionsGet, (info) => {
      const claims = h.claimsOf(info.request);
      if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
      return structuredClone(triggerFunctions);
    }),
    handle(op.createTriggerApiV1SchemaConnectionIdTablesTableNameTriggersPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(info.params.table_name);
      const b = w.body as Record<string, unknown> & { events: string[] };
      const detail = liveDetail(w.caller.connectionId, w.schema, table);
      if (detail?.owning_extension)
        return coded(409, "EXTENSION_OWNED_OBJECT", { status: "blocked" });
      if (b.timing === "INSTEAD OF" && detail?.kind !== "view") return coded(400, "HTTP_ERROR");
      const level = typeof b.level === "string" ? b.level : "ROW";
      const columns = Array.isArray(b.update_columns) ? (b.update_columns as string[]) : [];
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "trigger_created",
        sql: [
          `CREATE TRIGGER ${String(b.name)} ${String(b.timing)} ${b.events.join(" OR ")}${columns.length ? ` OF ${columns.join(", ")}` : ""} ON ${w.schema}.${table} FOR EACH ${level} EXECUTE FUNCTION ${String(b.function_schema)}.${String(b.function_name)}();`,
        ],
        risk: "normal",
        reasons: ["runs the function on every matching change"],
        apply: (d) => ({
          ...d,
          triggers: [
            ...(d.triggers ?? []),
            {
              name: String(b.name),
              timing: String(b.timing),
              events: b.events,
              level: level as "ROW",
              update_columns: columns,
              when_expression: null,
              function_binding: `${String(b.function_schema)}.${String(b.function_name)}()`,
              enable_state: "origin",
            },
          ],
        }),
      });
    }),
    handle(
      op.alterTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNamePatch,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        const table = String(info.params.table_name);
        const name = String(info.params.trigger_name);
        const state = typeof w.body.enable_state === "string" ? w.body.enable_state : null;
        const next = typeof w.body.new_name === "string" ? w.body.new_name : null;
        const sql: string[] = [];
        if (state) {
          const verb = {
            origin: "ENABLE",
            disabled: "DISABLE",
            replica: "ENABLE REPLICA",
            always: "ENABLE ALWAYS",
          }[state];
          sql.push(`ALTER TABLE ${w.schema}.${table} ${verb} TRIGGER ${name};`);
        }
        if (next) sql.push(`ALTER TRIGGER ${name} ON ${w.schema}.${table} RENAME TO ${next};`);
        const risky = state === "disabled" || state === "replica";
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "trigger_altered",
          sql,
          risk: risky ? "risky" : "safe",
          reasons: risky ? ["the trigger stops running for changes made here"] : [],
          apply: (d) => ({
            ...d,
            triggers: (d.triggers ?? []).map((t) =>
              t.name === name
                ? {
                    ...t,
                    name: next ?? t.name,
                    enable_state: (state ?? t.enable_state) as "origin",
                  }
                : t
            ),
          }),
        });
      }
    ),
    handle(
      op.dropTriggerApiV1SchemaConnectionIdTablesTableNameTriggersTriggerNameDelete,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        const table = String(info.params.table_name);
        const name = String(info.params.trigger_name);
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "trigger_dropped",
          sql: [`DROP TRIGGER ${name} ON ${w.schema}.${table}${w.body.cascade ? " CASCADE" : ""};`],
          risk: "destructive",
          reasons: ["the trigger's work stops for good"],
          apply: (d) => ({ ...d, triggers: (d.triggers ?? []).filter((t) => t.name !== name) }),
        });
      }
    ),
    handle(op.createTableApiV1SchemaConnectionIdTablesPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const body = w.body as unknown as CreateTableBody;
      const name = body.table_name;
      const columns = body.columns ?? [];
      const composite = body.composite_pk ?? [];
      const isKey = (c: (typeof columns)[number]) =>
        c.primary_key === true || composite.includes(c.name);
      const rls = body.rls ?? null;
      const policies = (rls?.policies ?? []) as PolicyDefinition[];
      const sql = [
        `CREATE TABLE ${w.schema}.${name} (${columns.map((c) => columnSql({ ...c, nullable: isKey(c) ? false : c.nullable })).join(", ")}${
          composite.length
            ? `, PRIMARY KEY (${composite.join(", ")})`
            : columns.some(isKey)
              ? `, PRIMARY KEY (${columns
                  .filter(isKey)
                  .map((c) => c.name)
                  .join(", ")})`
              : ""
        });`,
        ...(body.foreign_keys ?? []).map(
          (fk) =>
            `ALTER TABLE ${w.schema}.${name} ADD CONSTRAINT ${fk.name} FOREIGN KEY (${fk.columns.join(", ")}) REFERENCES ${fk.ref_schema ?? w.schema}.${fk.ref_table} (${fk.ref_columns.join(", ")}) ON DELETE ${fk.on_delete ?? "NO ACTION"};`
        ),
        ...(body.indexes ?? []).map(
          (i) =>
            `CREATE ${i.unique ? "UNIQUE " : ""}INDEX ${i.name} ON ${w.schema}.${name} USING ${i.method ?? "btree"} (${i.columns.join(", ")});`
        ),
        ...(body.unique_constraints ?? []).map(
          (u) =>
            `ALTER TABLE ${w.schema}.${name} ADD CONSTRAINT ${u.name} UNIQUE (${u.columns.join(", ")});`
        ),
        ...(body.check_constraints ?? []).map(
          (c) =>
            `ALTER TABLE ${w.schema}.${name} ADD CONSTRAINT ${c.name} CHECK (${c.column_name} ${c.constraint.operator}${"value" in c.constraint && c.constraint.value !== undefined ? ` ${String(c.constraint.value)}` : ""});`
        ),
        ...(rls?.enabled ? [`ALTER TABLE ${w.schema}.${name} ENABLE ROW LEVEL SECURITY;`] : []),
        ...policies.map(
          (p) =>
            `CREATE POLICY ${p.name} ON ${w.schema}.${name} FOR ${p.command ?? "ALL"}${p.using ? ` USING (${policySql(p.using)})` : ""}${p.with_check ? ` WITH CHECK (${policySql(p.with_check)})` : ""};`
        ),
      ];
      if (liveDetail(w.caller.connectionId, w.schema, name)) {
        return HttpResponse.json(
          {
            code: "SCHEMA_REQUEST_INVALID",
            error: `Table "${name}" already exists.`,
            detail: { code: "SCHEMA_REQUEST_INVALID", message: `Table "${name}" already exists.` },
            request_id: "mock",
          },
          { status: 400 }
        );
      }
      return registry(w.caller, w.body, {
        schema: w.schema,
        table: name,
        kind: "table_created",
        sql,
        risk: rls?.enabled ? "security_sensitive" : "normal",
        reasons: rls?.enabled ? ["the table starts with row-level security"] : [],
        apply: (d) => d,
        onApply: () =>
          addTable(
            w.caller.connectionId,
            detailOf(name, {
              schema: w.schema,
              columns: columns.map((c) =>
                columnInfo(
                  c.name,
                  c.vector_dimensions ? `vector(${c.vector_dimensions})` : c.data_type,
                  {
                    nullable: isKey(c) ? false : (c.nullable ?? true),
                    is_primary_key: isKey(c),
                    default: c.default ?? null,
                  }
                )
              ),
              tableEpoch: null,
              rowEstimate: 0,
              extra: {
                comment: null,
                rls: { enabled: rls?.enabled ?? false, forced: rls?.forced ?? false, known: true },
                indexes: (body.indexes ?? []).map((i) => ({
                  name: i.name,
                  columns: i.columns,
                  method: i.method ?? "btree",
                  unique: i.unique ?? false,
                  partial: typeof i.predicate === "string",
                  predicate: i.predicate ?? null,
                })),
              },
            })
          ),
      });
    }),
    handle(op.listPolicyCapabilitiesApiV1SchemaPolicyCapabilitiesGet, () =>
      structuredClone(policyCapabilities)
    ),
    handle(op.createPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(info.params.table_name);
      const policy = w.body.policy as PolicyDefinition;
      const using = policySql(policy.using);
      const check = policySql(policy.with_check);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "policy_created",
        sql: [
          `CREATE POLICY ${policy.name} ON ${w.schema}.${table} AS ${policy.mode ?? "PERMISSIVE"} FOR ${policy.command ?? "ALL"} TO ${policy.roles?.length ? policy.roles.join(", ") : "PUBLIC"}${using ? ` USING (${using})` : ""}${check ? ` WITH CHECK (${check})` : ""};`,
        ],
        risk: "security_sensitive",
        reasons: ["changes which rows each role can see or write"],
        apply: (d) => ({
          ...d,
          policies: [
            ...(d.policies ?? []),
            {
              name: policy.name,
              command: policy.command ?? "ALL",
              permissive: policy.mode ?? "PERMISSIVE",
              roles: policy.roles ?? [],
              using: using ? `(${using})` : null,
              with_check: check ? `(${check})` : null,
              editable_visual: true,
              source: "visual_editor",
              policy_ast: policy,
            },
          ],
        }),
      });
    }),
    handle(
      op.alterPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPolicyNamePatch,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        const table = String(info.params.table_name);
        const name = String(info.params.policy_name);
        const body = w.body as {
          new_name?: string;
          roles?: string[];
          using?: PolicyDefinition["using"];
          with_check?: PolicyDefinition["with_check"];
        };
        const using = policySql(body.using);
        const check = policySql(body.with_check);
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "policy_altered",
          sql: [
            ...(body.roles || using || check
              ? [
                  `ALTER POLICY ${name} ON ${w.schema}.${table}${body.roles ? ` TO ${body.roles.length ? body.roles.join(", ") : "PUBLIC"}` : ""}${using ? ` USING (${using})` : ""}${check ? ` WITH CHECK (${check})` : ""};`,
                ]
              : []),
            ...(body.new_name
              ? [`ALTER POLICY ${name} ON ${w.schema}.${table} RENAME TO ${body.new_name};`]
              : []),
          ],
          risk: "security_sensitive",
          reasons: ["changes which rows each role can see or write"],
          apply: (d) => ({
            ...d,
            policies: (d.policies ?? []).map((p) =>
              p.name === name
                ? {
                    ...p,
                    name: body.new_name ?? p.name,
                    roles: body.roles ?? p.roles,
                    using: using ? `(${using})` : p.using,
                    with_check: check ? `(${check})` : p.with_check,
                    policy_ast: {
                      ...p.policy_ast,
                      name: body.new_name ?? p.name,
                      roles: body.roles ?? p.roles ?? [],
                      using: body.using ?? p.policy_ast?.using ?? null,
                      with_check: body.with_check ?? p.policy_ast?.with_check ?? null,
                    },
                  }
                : p
            ),
          }),
        });
      }
    ),
    handle(
      op.dropPolicyApiV1SchemaConnectionIdTablesTableNamePoliciesPolicyNameDelete,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        const table = String(info.params.table_name);
        const name = String(info.params.policy_name);
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "policy_dropped",
          sql: [`DROP POLICY ${name} ON ${w.schema}.${table};`],
          risk: "security_sensitive",
          reasons: ["rows the policy governed are no longer filtered by it"],
          confirm: true,
          apply: (d) => ({ ...d, policies: (d.policies ?? []).filter((p) => p.name !== name) }),
        });
      }
    ),
    ...(
      [
        ["enable", op.enableRlsApiV1SchemaConnectionIdTablesTableNameRlsEnablePost],
        ["disable", op.disableRlsApiV1SchemaConnectionIdTablesTableNameRlsDisablePost],
        ["force", op.forceRlsApiV1SchemaConnectionIdTablesTableNameRlsForcePost],
        ["no_force", op.noForceRlsApiV1SchemaConnectionIdTablesTableNameRlsNoForcePost],
      ] as const
    ).map(([action, route]) =>
      handle(route, async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        const table = String(info.params.table_name);
        const decreases = action === "disable" || action === "no_force";
        const statement = {
          enable: "ENABLE ROW LEVEL SECURITY",
          disable: "DISABLE ROW LEVEL SECURITY",
          force: "FORCE ROW LEVEL SECURITY",
          no_force: "NO FORCE ROW LEVEL SECURITY",
        }[action];
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: {
            enable: "rls_enabled",
            disable: "rls_disabled",
            force: "rls_forced",
            no_force: "rls_no_force",
          }[action],
          sql: [`ALTER TABLE ${w.schema}.${table} ${statement};`],
          risk: "security_sensitive",
          reasons: [
            decreases ? "lowers who is held to the table's policies" : "changes who can see rows",
          ],
          confirm: decreases,
          apply: (d) => ({
            ...d,
            rls: {
              known: true,
              enabled:
                action === "enable"
                  ? true
                  : action === "disable"
                    ? false
                    : (d.rls?.enabled ?? false),
              forced:
                action === "force"
                  ? true
                  : action === "no_force"
                    ? false
                    : (d.rls?.forced ?? false),
            },
          }),
        });
      })
    ),
    handle(op.listAllExtensionsApiV1ExtensionsConnectionIdGet, (info) => {
      const claims = h.claimsOf(info.request);
      if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
      const extensions = structuredClone(extensionsOf(String(info.params.connection_id)));
      return {
        extensions,
        installed_count: extensions.filter((e) => e.installed).length,
        total_available: extensions.length,
      };
    }),
    handle(op.createIndexApiV1SchemaConnectionIdIndexesPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(w.body.table_name);
      const index = (w.body.index ?? {}) as Record<string, unknown>;
      if (index.concurrently === true && w.body.concurrently !== true) {
        return coded(422, "VALIDATION_ERROR");
      }
      const columns = Array.isArray(index.columns) ? index.columns.map(String) : [];
      const method = typeof index.method === "string" ? index.method : "btree";
      const withs = ["vector_lists", "vector_m", "vector_ef_construction"]
        .filter((k) => typeof index[k] === "number")
        .map((k) => `${k.replace("vector_", "")} = ${String(index[k])}`);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "index_created",
        sql: [
          `CREATE ${index.unique ? "UNIQUE " : ""}INDEX ${w.body.concurrently ? "CONCURRENTLY " : ""}${String(index.name)} ON ${w.schema}.${table} USING ${method} (${columns.join(", ")})${withs.length ? ` WITH (${withs.join(", ")})` : ""}${index.predicate ? ` WHERE ${String(index.predicate)}` : ""};`,
        ],
        risk: "normal",
        reasons: w.body.concurrently
          ? ["builds without locking writes, in the background"]
          : ["locks writes while it builds"],
        apply: (d) => ({
          ...d,
          indexes: [
            ...(d.indexes ?? []),
            {
              name: String(index.name),
              columns,
              method,
              unique: index.unique === true,
              partial: typeof index.predicate === "string",
              predicate: typeof index.predicate === "string" ? index.predicate : null,
            },
          ],
        }),
      });
    }),
    handle(op.renameIndexApiV1SchemaConnectionIdIndexesIndexNameRenamePatch, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const index = String(info.params.index_name);
      const table = tableOfIndex(w.caller.connectionId, w.schema, index);
      if (!table) return coded(404, "INDEX_NOT_FOUND");
      const next = String(w.body.new_name);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "index_renamed",
        sql: [`ALTER INDEX ${w.schema}.${index} RENAME TO ${next};`],
        risk: "safe",
        reasons: [],
        apply: (d) => ({
          ...d,
          indexes: (d.indexes ?? []).map((i) => (i.name === index ? { ...i, name: next } : i)),
        }),
      });
    }),
    handle(op.dropIndexApiV1SchemaConnectionIdIndexesIndexNameDelete, async (info) => {
      if (new URL(info.request.url).search) return coded(400, "OPTIONS_MOVED_TO_BODY");
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const index = String(info.params.index_name);
      const table = tableOfIndex(w.caller.connectionId, w.schema, index);
      if (!table) return coded(404, "INDEX_NOT_FOUND");
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "index_dropped",
        sql: [`DROP INDEX ${w.schema}.${index};`],
        risk: "risky",
        reasons: ["queries that used this index may slow down"],
        apply: (d) => ({ ...d, indexes: (d.indexes ?? []).filter((i) => i.name !== index) }),
      });
    }),
    handle(op.addPrimaryKeyApiV1SchemaConnectionIdConstraintsPkPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(w.body.table);
      const columns = (w.body.columns as string[]) ?? [];
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "pk_added",
        sql: [
          `ALTER TABLE ${w.schema}.${table} ADD CONSTRAINT ${String(w.body.name)} PRIMARY KEY (${columns.join(", ")});`,
        ],
        risk: "risky",
        reasons: ["fails if any row repeats or leaves the key empty"],
        apply: (d) => ({
          ...d,
          primary_key: columns,
          columns: (d.columns ?? []).map((c) =>
            columns.includes(c.name) ? { ...c, is_primary_key: true, nullable: false } : c
          ),
        }),
      });
    }),
    handle(op.addUniqueConstraintApiV1SchemaConnectionIdConstraintsUniquePost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(w.body.table);
      const columns = (w.body.columns as string[]) ?? [];
      const name = String(w.body.name);
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "unique_constraint_added",
        sql: [
          `ALTER TABLE ${w.schema}.${table} ADD CONSTRAINT ${name} UNIQUE (${columns.join(", ")});`,
        ],
        risk: "risky",
        reasons: ["fails if any two rows already share these values"],
        apply: (d) => ({
          ...d,
          unique_constraints: [...(d.unique_constraints ?? []), { name, columns }],
        }),
      });
    }),
    handle(op.addCheckConstraintApiV1SchemaConnectionIdConstraintsCheckPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(w.body.table);
      const name = String(w.body.name);
      const rule = (w.body.constraint ?? {}) as { operator?: string; value?: unknown };
      const sqltext = `CHECK ((${String(w.body.column_name)} ${String(rule.operator)}${rule.value === undefined || rule.value === null ? "" : ` ${typeof rule.value === "string" ? `'${rule.value}'` : String(rule.value)}`}))`;
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "check_constraint_added",
        sql: [`ALTER TABLE ${w.schema}.${table} ADD CONSTRAINT ${name} ${sqltext};`],
        risk: "risky",
        reasons: ["fails if any row already breaks the rule"],
        apply: (d) => ({
          ...d,
          check_constraints: [...(d.check_constraints ?? []), { name, sqltext }],
        }),
      });
    }),
    handle(op.addForeignKeyApiV1SchemaConnectionIdConstraintsFkPost, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(w.body.table);
      const b = w.body as Record<string, unknown> & { columns: string[]; ref_columns: string[] };
      const refSchema = typeof b.ref_schema === "string" ? b.ref_schema : w.schema;
      const onDelete = (b.on_delete as string | undefined) ?? "NO ACTION";
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "fk_added",
        sql: [
          `ALTER TABLE ${w.schema}.${table} ADD CONSTRAINT ${String(b.name)} FOREIGN KEY (${b.columns.join(", ")}) REFERENCES ${refSchema}.${String(b.ref_table)} (${b.ref_columns.join(", ")}) ON DELETE ${onDelete};`,
        ],
        risk: "risky",
        reasons: ["fails if any row refers to a missing row"],
        apply: (d) => ({
          ...d,
          foreign_keys: [
            ...(d.foreign_keys ?? []),
            {
              name: String(b.name),
              columns: b.columns,
              ref_columns: b.ref_columns,
              ref_schema: refSchema,
              ref_table: String(b.ref_table),
              on_delete: onDelete as "NO ACTION",
              on_update: ((b.on_update as string | undefined) ?? "NO ACTION") as "NO ACTION",
            },
          ],
        }),
      });
    }),
    handle(
      op.alterForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNamePut,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        if (w.body.constraint_name !== info.params.constraint_name)
          return coded(400, "BODY_PATH_MISMATCH");
        const table = String(w.body.table);
        const name = String(w.body.constraint_name);
        const onDelete = (w.body.on_delete as string | undefined) ?? "NO ACTION";
        const onUpdate = (w.body.on_update as string | undefined) ?? "NO ACTION";
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "fk_modified",
          sql: [
            `ALTER TABLE ${w.schema}.${table} DROP CONSTRAINT ${name};`,
            `ALTER TABLE ${w.schema}.${table} ADD CONSTRAINT ${name} FOREIGN KEY (...) ON DELETE ${onDelete} ON UPDATE ${onUpdate};`,
          ],
          risk: "destructive",
          reasons: ["drops and recreates the key"],
          apply: (d) => ({
            ...d,
            foreign_keys: (d.foreign_keys ?? []).map((k) =>
              k.name === name
                ? { ...k, on_delete: onDelete as "NO ACTION", on_update: onUpdate as "NO ACTION" }
                : k
            ),
          }),
        });
      }
    ),
    handle(
      op.renameForeignKeyApiV1SchemaConnectionIdConstraintsFkConstraintNameRenamePatch,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        if (w.body.old_name !== info.params.constraint_name)
          return coded(400, "BODY_PATH_MISMATCH");
        const table = String(w.body.table);
        const name = String(w.body.old_name);
        const next = String(w.body.new_name);
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "fk_renamed",
          sql: [`ALTER TABLE ${w.schema}.${table} RENAME CONSTRAINT ${name} TO ${next};`],
          risk: "safe",
          reasons: [],
          apply: (d) => ({
            ...d,
            foreign_keys: (d.foreign_keys ?? []).map((k) =>
              k.name === name ? { ...k, name: next } : k
            ),
          }),
        });
      }
    ),
    handle(
      op.dropConstraintApiV1SchemaConnectionIdConstraintsConstraintNameDelete,
      async (info) => {
        const w = await writeOf(info);
        if (w instanceof Response) return w;
        const table = String(w.body.table);
        const name = String(info.params.constraint_name);
        const isPk = name.endsWith("_pkey");
        return registry(w.caller, w.body, {
          schema: w.schema,
          table,
          kind: "constraint_dropped",
          sql: [
            `ALTER TABLE ${w.schema}.${table} DROP CONSTRAINT ${name}${w.body.cascade ? " CASCADE" : ""};`,
          ],
          risk: isPk ? "destructive" : "risky",
          reasons: isPk ? ["removes the key rows are edited by"] : ["stops enforcing this rule"],
          apply: (d) => ({
            ...d,
            primary_key: isPk ? [] : d.primary_key,
            columns: isPk
              ? (d.columns ?? []).map((c) => ({ ...c, is_primary_key: false }))
              : d.columns,
            unique_constraints: (d.unique_constraints ?? []).filter((c) => c.name !== name),
            check_constraints: (d.check_constraints ?? []).filter((c) => c.name !== name),
            foreign_keys: (d.foreign_keys ?? []).filter((k) => k.name !== name),
          }),
        });
      }
    ),
    handle(op.renameTableApiV1SchemaConnectionIdTablesTableNameRenamePatch, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(info.params.table_name);
      const next = String(w.body.new_name);
      if (liveDetail(w.caller.connectionId, w.schema, table)?.owning_extension) {
        return coded(409, "EXTENSION_OWNED_OBJECT", { status: "blocked" });
      }
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "table_renamed",
        sql: [`ALTER TABLE ${w.schema}.${table} RENAME TO ${next};`],
        risk: "risky",
        reasons: ["queries and code that name the table stop working"],
        apply: (d) => ({ ...d, name: next }),
      });
    }),
    handle(op.setTableCommentApiV1SchemaConnectionIdTablesTableNameCommentPut, async (info) => {
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(info.params.table_name);
      const comment = typeof w.body.comment === "string" ? w.body.comment : null;
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "table_comment_set",
        sql: [`COMMENT ON TABLE ${w.schema}.${table} IS ${comment ? `'${comment}'` : "NULL"};`],
        risk: "safe",
        reasons: [],
        apply: (d) => ({ ...d, comment }),
      });
    }),
    handle(op.dropTableApiV1SchemaConnectionIdTablesTableNameDelete, async (info) => {
      if (new URL(info.request.url).search) return coded(400, "OPTIONS_MOVED_TO_BODY");
      const w = await writeOf(info);
      if (w instanceof Response) return w;
      const table = String(info.params.table_name);
      if (liveDetail(w.caller.connectionId, w.schema, table)?.owning_extension) {
        return coded(409, "EXTENSION_OWNED_OBJECT", { status: "blocked" });
      }
      return registry(w.caller, w.body, {
        schema: w.schema,
        table,
        kind: "table_dropped",
        sql: [`DROP TABLE ${w.schema}.${table}${w.body.cascade ? " CASCADE" : ""};`],
        risk: "destructive",
        reasons: ["drops the table and every row in it"],
        apply: () => null,
      });
    }),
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
        const incoming = referencingOf(detail);
        return { referencing_foreign_keys: incoming, total: incoming.length };
      }
    ),
    // The whole schema as SQL, streamed in chunks. `sales` is refused, so the e2e test can follow
    // a refused export back to the list.
    handle(op.exportSchemaSqlApiV1SchemaConnectionIdExportGet, (info) => {
      const t = readFor(info);
      if (t instanceof Response) return t;
      if (t.schema === "sales") return coded(403, "INSUFFICIENT_PRIVILEGES");
      const chunks = tableListOf(t.schema).tables.map(
        (table) => `CREATE TABLE ${t.schema}.${table.name} ();\n`
      );
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoder.encode(`-- Schema ${t.schema}\n`));
          for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
          controller.close();
        },
      });
      return new HttpResponse(body, {
        headers: {
          "content-type": "application/sql",
          "content-disposition": `attachment; filename="schema_app_${t.schema}.sql"`,
        },
      }) as never;
    }),
    handle(op.getProjectedTableApiV1SchemaConnectionIdTablesTableNameProjectedGet, (info) => {
      const detail = tableFor(info);
      return detail instanceof Response ? detail : projectedTableOf(detail);
    }),
    handle(op.exportTableStructureApiV1SchemaConnectionIdTablesTableNameExportGet, (info) => {
      const detail = tableFor(info);
      return detail instanceof Response ? detail : exportOf(detail);
    }),
    handle(op.listTablesApiV1SchemaConnectionIdTablesGet, (info) => {
      const t = readFor(info);
      if (t instanceof Response) return t;
      const list = tableListOf(t.schema);
      const tables = liveTables(String(info.params.connection_id), t.schema, list.tables);
      return { ...list, tables, total: tables.length };
    }),
    handle(op.getFullSnapshotApiV1SchemaConnectionIdGet, (info) => {
      const t = readFor(info);
      return t instanceof Response ? t : snapshotOf(t.schema);
    }),
    handle(op.getProjectedSchemaApiV1SchemaConnectionIdProjectedGet, (info) => {
      const t = readFor(info);
      return t instanceof Response ? t : projectedOf(t.schema);
    }),
    handle(op.listSequencesApiV1SchemaConnectionIdSequencesGet, (info) => {
      const t = readFor(info);
      if (t instanceof Response) return t;
      const sequences = structuredClone(sequencesOf(String(info.params.connection_id), t.schema));
      return { sequences, total: sequences.length };
    }),
    handle(op.listTypesApiV1SchemaConnectionIdTypesGet, (info) => {
      const t = readFor(info);
      if (t instanceof Response) return t;
      const types = structuredClone(typesOf(String(info.params.connection_id), t.schema));
      return { types, total: types.length };
    }),
    handle(op.getAccessMatrixApiV1SchemaConnectionIdAccessMatrixGet, (info) => {
      const t = readFor(info);
      return t instanceof Response
        ? t
        : structuredClone(
            accessMatrixBySchema[t.schema] ?? {
              summary: { ok: 0, warning: 0, critical: 0, unknown: 0 },
              tables: [],
            }
          );
    }),
    handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, (info) => {
      const t = readFor(info);
      if (t instanceof Response) return t;
      return { ...epochsOf(t.schema), schema_epoch: epochOf(String(info.params.connection_id)) };
    }),

    // Compare (D28): every source starts a job that answers `202`; the first status read reports
    // it processing and the next one completed, so the page's poll is exercised end to end.
    handle(op.requestSchemaDiffApiV1SchemaDiffPost, async (info) => {
      const claims = h.claimsOf(info.request);
      if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
      const body = (await info.request.json()) as {
        source_connection_id: string;
        target_connection_id: string;
        schema_name: string;
      };
      const find = (id: string) =>
        state.connections.find((c) => c.id === id && c.workspace_id === claims.workspace_id);
      const source = find(body.source_connection_id);
      const target = find(body.target_connection_id);
      if (!source || !target) return coded(404, "CONNECTION_NOT_FOUND");
      return diffJobOf(connectionDiff(source.name, target.name, body.schema_name));
    }),
    handle(op.diffLiveAgainstSqlApiV1SchemaConnectionIdDiffAgainstSqlPost, async (info) => {
      const t = diffReadFor(info);
      if (t instanceof Response) return t;
      const body = (await info.request.json()) as { schema_name: string; schema_sql: string };
      const live = liveTables(
        t.connectionId,
        body.schema_name,
        tableListOf(body.schema_name).tables
      );
      return diffJobOf(sqlDiff(t.name, body.schema_name, body.schema_sql, live));
    }),
    handle(op.diffLiveAgainstCalyphApiV1SchemaConnectionIdDiffAgainstCalyphPost, async (info) => {
      const t = diffReadFor(info);
      if (t instanceof Response) return t;
      const form = await info.request.formData();
      const file = form.get("backup_file");
      const schema = String(form.get("schema_name") ?? "public");
      const name = file instanceof File ? file.name : "backup.calyph.gz";
      return diffJobOf(backupDiff(t.name, schema, name));
    }),
    handle(op.getDiffStatusApiV1SchemaDiffJobIdStatusGet, (info) => {
      const claims = h.claimsOf(info.request);
      if (!claims?.sub || !claims.workspace_id) return h.unauthorized();
      const job = diffJobs.get(String(info.params.job_id));
      if (!job) return coded(404, "DIFF_JOB_NOT_FOUND");
      job.reads += 1;
      return job.reads === 1
        ? { job_id: job.id, status: "PROCESSING" as const, result: null, error: null }
        : { job_id: job.id, status: "COMPLETED" as const, result: job.result, error: null };
    }),
    handle(op.createDiffMigrationApiV1SchemaConnectionIdDiffMigrationPost, async (info) => {
      const caller = writerFor(info, h.claimsOf, h.unauthorized);
      if (caller instanceof Response) return caller;
      const body = (await info.request.json()) as { label: string; up_sql: string };
      return {
        migration_id: crypto.randomUUID(),
        version: "20261205120000",
        label: body.label,
        generated_by: "diff",
        has_conflict: false,
        syntax_valid: true,
        parser_fallback_objects: [],
      };
    }),
    // History diff (Phase 6 task 63): one column added between the two versions; semantic mode
    // counts changes, structural counts migrations.
    handle(op.migrationHistoryDiffApiV1SchemaConnectionIdHistoryDiffPost, async (info) => {
      const t = diffReadFor(info);
      if (t instanceof Response) return t;
      const body = (await info.request.json()) as {
        from_version: string;
        to_version: string;
        semantic?: boolean;
      };
      return {
        from_version: body.from_version,
        to_version: body.to_version,
        migration_count: body.semantic ? 5 : 1,
        changes: [
          {
            kind: "column_added" as const,
            object_type: "column" as const,
            object_name: "note_206",
            table_name: "public.orders",
            is_destructive: false,
            detail: "Column note_206 added to public.orders.",
            migration_label: null,
            migration_order_index: null,
            migration_version: body.to_version,
            sql: null,
          },
        ],
        up_sql: "ALTER TABLE public.orders ADD COLUMN note_206 text;",
        down_sql: null,
        has_destructive_changes: false,
        summary: body.semantic
          ? "5 changes between these points: 5 columns added."
          : "1 change between the two points: 1 column added.",
      };
    }),
  ];
}

type PolicyNode = NonNullable<PolicyDefinition["using"]>;
type PolicyLeaf = Exclude<PolicyNode["right"], PolicyNode | unknown[] | null | undefined>;

/** The mock's stand-in for the server's policy compiler: readable SQL for the preview. */
function policySql(node: PolicyNode | PolicyLeaf | PolicyLeaf[] | null | undefined): string {
  if (!node) return "";
  if (Array.isArray(node)) return node.map((n) => policySql(n)).join(", ");
  if ("operator" in node) {
    const left = policySql(node.left as PolicyNode | PolicyLeaf);
    const right = policySql(node.right as PolicyNode | PolicyLeaf | PolicyLeaf[]);
    switch (node.operator) {
      case "NOT":
        return `NOT (${left})`;
      case "AND":
      case "OR":
        return `(${left}) ${node.operator} (${right})`;
      case "IS NULL":
      case "IS NOT NULL":
        return `${left} ${node.operator}`;
      case "IN":
        return `${left} IN (${right})`;
      default:
        return `${left} ${node.operator} ${right}`;
    }
  }
  switch (node.kind) {
    case "column":
      return node.column ?? "";
    case "literal":
      return typeof node.value === "string" ? `'${node.value}'` : String(node.value);
    case "auth_uid":
      return "auth.uid()";
    case "auth_jwt_claim":
      return `auth.jwt() ->> '${node.claim ?? ""}'`;
    case "current_user":
      return "current_user";
    case "current_role":
      return "current_role";
  }
}

interface DiffJob {
  id: string;
  result: DiffResult;
  reads: number;
}

/** The started diff jobs, by id; a job lives for the server's run like the server's own cache. */
const diffJobs = new Map<string, DiffJob>();

function diffJobOf(result: DiffResult): DiffJobResponse {
  const id = crypto.randomUUID();
  diffJobs.set(id, { id, result, reads: 0 });
  return { job_id: id, status: "PENDING", result: null, error: null };
}

type Change = DiffResult["changes"][number];
const change = (c: Partial<Change> & Pick<Change, "kind" | "object_type" | "object_name">) =>
  ({
    table_name: null,
    detail: null,
    is_destructive: false,
    sql: null,
    migration_version: null,
    migration_order_index: null,
    migration_label: null,
    ...c,
  }) satisfies Change;

function summaryOf(changes: Change[]): string {
  const destructive = changes.filter((c) => c.is_destructive).length;
  return changes.length === 0
    ? "No differences."
    : `${changes.length} change${changes.length === 1 ? "" : "s"}, ${destructive} destructive.`;
}

/** Another connection: it has an audit table this one lacks and no `legacy_flag` column. */
function connectionDiff(source: string, target: string, schema: string): DiffResult {
  const changes = [
    change({
      kind: "table_added",
      object_type: "table",
      object_name: "audit_log",
      detail: "Exists in the target only.",
    }),
    change({
      kind: "column_dropped",
      object_type: "column",
      object_name: "legacy_flag",
      table_name: "users",
      is_destructive: true,
      detail: "Its data is lost.",
    }),
    change({
      kind: "index_added",
      object_type: "index",
      object_name: "audit_log_created_idx",
      table_name: "audit_log",
    }),
  ];
  return {
    source_label: source,
    target_label: target,
    diff_source: "live",
    has_destructive_changes: true,
    summary: summaryOf(changes),
    changes,
    sql: [
      `CREATE TABLE ${schema}.audit_log (id bigint PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());`,
      `CREATE INDEX audit_log_created_idx ON ${schema}.audit_log (created_at);`,
      `ALTER TABLE ${schema}.users DROP COLUMN legacy_flag;`,
    ].join("\n"),
  };
}

/** Pasted SQL: each `CREATE TABLE` this connection lacks is a table to add. */
function sqlDiff(
  source: string,
  schema: string,
  sql: string,
  live: readonly { name: string }[]
): DiffResult {
  const have = new Set(live.map((t) => t.name));
  const statements = [
    ...sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?([^\s(]+)\s*\(([^;]*)\)\s*;?/gi),
  ];
  const added = statements.filter((s) => !have.has(s[1]!.split(".").pop()!.replaceAll('"', "")));
  const changes = added.map((s) =>
    change({
      kind: "table_added",
      object_type: "table",
      object_name: s[1]!.split(".").pop()!.replaceAll('"', ""),
    })
  );
  return {
    source_label: source,
    target_label: "Pasted SQL",
    diff_source: "schema_only",
    has_destructive_changes: false,
    summary: summaryOf(changes),
    changes,
    sql: added
      .map((s) => `CREATE TABLE ${schema}.${s[1]!.split(".").pop()} (${s[2]!.trim()});`)
      .join("\n"),
  };
}

/** A backup file: it holds an enum this connection lacks. */
function backupDiff(source: string, schema: string, file: string): DiffResult {
  const changes = [
    change({ kind: "enum_added", object_type: "enum", object_name: "order_status" }),
  ];
  return {
    source_label: source,
    target_label: file,
    diff_source: "schema_only",
    has_destructive_changes: false,
    summary: summaryOf(changes),
    changes,
    sql: `CREATE TYPE ${schema}.order_status AS ENUM ('pending', 'shipped');`,
  };
}
