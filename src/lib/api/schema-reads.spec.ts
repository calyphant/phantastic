import { describe, expect, it } from "vitest";
import {
  createApiClient,
  exportTableDefinition,
  getAccessMatrix,
  getIndexMethods,
  getPolicyCapabilities,
  getProjectedSchema,
  getProjectedTable,
  getReferencingForeignKeys,
  getSchemaEpochs,
  getSchemaSnapshot,
  listConstraints,
  listRoles,
  listSchemaTables,
  listSequences,
  listTriggerFunctions,
  listUserTypes,
} from "#lib/api/index.ts";
import { epochsOf, projectedOf, tableListOf } from "#lib/testing/api/fixtures/schema.ts";
import { SERIES } from "#lib/testing/api/fixtures/migrations.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 5 task 7: every schema read, each sending `schema_name` where its route takes one.

const client = createApiClient({ baseUrl: "http://api.test" });

/** Record each request's path and query, and answer with the given body. */
function recorder() {
  const seen: string[] = [];
  const record = (request: ResolverInfo["request"]) => {
    const url = new URL(request.url);
    seen.push(`${url.pathname.replace(/^\/api\/v1\/schema/, "")}${url.search}`);
  };
  return { seen, record };
}

const C = CONNECTION_ID;

describe("schema reads (Phase 5)", () => {
  it("reads the list, the projection and the epochs of the named schema", async () => {
    const { seen, record } = recorder();
    server.use(
      handle(op.listTablesApiV1SchemaConnectionIdTablesGet, ({ request }) => {
        record(request);
        return tableListOf("public");
      }),
      handle(op.getProjectedSchemaApiV1SchemaConnectionIdProjectedGet, ({ request }) => {
        record(request);
        return projectedOf("public");
      }),
      handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, ({ request }) => {
        record(request);
        return epochsOf("sales");
      })
    );
    expect((await listSchemaTables(client, C, "public")).projection_banner?.pending_count).toBe(1);
    expect((await getProjectedSchema(client, C, "public")).pending_projected_state).not.toBeNull();
    expect((await getSchemaEpochs(client, C, "sales")).schema_epoch).toBe(7);
    expect(seen).toEqual([
      `/${C}/tables?schema_name=public`,
      `/${C}/projected?schema_name=public`,
      `/${C}/schema-epochs?schema_name=sales`,
    ]);
  });

  it("sends series_id on the projected read only when set (Phase 6 task 62, D26)", async () => {
    const { seen, record } = recorder();
    server.use(
      handle(op.getProjectedSchemaApiV1SchemaConnectionIdProjectedGet, ({ request }) => {
        record(request);
        return projectedOf("public");
      })
    );
    await getProjectedSchema(client, C, "public", SERIES.billing.id);
    await getProjectedSchema(client, C, "public");
    expect(seen).toEqual([
      `/${C}/projected?schema_name=public&series_id=${SERIES.billing.id}`,
      `/${C}/projected?schema_name=public`,
    ]);
  });

  it("reads per-table routes with the table in the path and the schema in the query", async () => {
    const { seen, record } = recorder();
    server.use(
      handle(
        op.getProjectedTableApiV1SchemaConnectionIdTablesTableNameProjectedGet,
        ({ request }) => {
          record(request);
          const { live_state: _live, ...rest } = projectedOf("public");
          void _live;
          return {
            ...rest,
            live_state: {
              name: "users",
              schema_name: "public",
              columns: [],
              foreign_keys: [],
              indexes: [],
              check_constraints: [],
              unique_constraints: [],
              policies: [],
            },
          } as never;
        }
      ),
      handle(op.listConstraintsApiV1SchemaConnectionIdConstraintsGet, ({ request }) => {
        record(request);
        return { constraints: [], total: 0 } as never;
      }),
      handle(
        op.listReferencingForeignKeysApiV1SchemaConnectionIdTablesTableNameReferencingForeignKeysGet,
        ({ request }) => {
          record(request);
          return { foreign_keys: [] } as never;
        }
      ),
      handle(
        op.exportTableStructureApiV1SchemaConnectionIdTablesTableNameExportGet,
        ({ request }) => {
          record(request);
          return { sql: "CREATE TABLE users ();" } as never;
        }
      )
    );
    await getProjectedTable(client, C, "sales", "invoices");
    await listConstraints(client, C, "public", "users");
    await getReferencingForeignKeys(client, C, "public", "users");
    await exportTableDefinition(client, C, "public", "users");
    expect(seen).toEqual([
      `/${C}/tables/invoices/projected?schema_name=sales`,
      `/${C}/constraints?schema_name=public&table_name=users`,
      `/${C}/tables/users/referencing-foreign-keys?schema_name=public`,
      `/${C}/tables/users/export?schema_name=public&include_drop=false`,
    ]);
  });

  it("reads the schema-wide lists with the schema, and the database-wide ones without", async () => {
    const { seen, record } = recorder();
    const answer =
      (body: unknown) =>
      ({ request }: ResolverInfo) => {
        record(request);
        return body as never;
      };
    server.use(
      handle(op.getFullSnapshotApiV1SchemaConnectionIdGet, answer({ tables: [] })),
      handle(op.listSequencesApiV1SchemaConnectionIdSequencesGet, answer({ sequences: [] })),
      handle(op.getAccessMatrixApiV1SchemaConnectionIdAccessMatrixGet, answer({ tables: [] })),
      handle(op.listTypesApiV1SchemaConnectionIdTypesGet, answer({ types: [] })),
      handle(op.listRolesApiV1SchemaConnectionIdRolesGet, answer({ roles: [] })),
      handle(
        op.listTriggerFunctionsApiV1SchemaConnectionIdTriggerFunctionsGet,
        answer({ functions: [] })
      ),
      handle(op.listIndexMethodsApiV1SchemaIndexMethodsGet, answer({ methods: [] })),
      handle(
        op.listPolicyCapabilitiesApiV1SchemaPolicyCapabilitiesGet,
        answer({ policy_commands: [] })
      )
    );
    await getSchemaSnapshot(client, C, "public");
    await listSequences(client, C, "public");
    await getAccessMatrix(client, C, "public");
    await listUserTypes(client, C, "public");
    await listUserTypes(client, C, "public", undefined, "enum");
    await listRoles(client, C);
    await listTriggerFunctions(client, C);
    await getIndexMethods(client);
    await getPolicyCapabilities(client);
    expect(seen).toEqual([
      `/${C}?schema_name=public`,
      `/${C}/sequences?schema_name=public`,
      `/${C}/access-matrix?schema_name=public`,
      `/${C}/types?schema_name=public`,
      `/${C}/types?schema_name=public&kind=enum`,
      `/${C}/roles`,
      `/${C}/trigger-functions`,
      `/index-methods`,
      `/policy-capabilities`,
    ]);
  });

  it("refuses a read without the schema at compile time", () => {
    // @ts-expect-error the schema name is required: the route's `public` default is wrong elsewhere.
    const call = () => listSchemaTables(client, C);
    expect(typeof call).toBe("function");
  });
});
