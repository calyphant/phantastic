import { isHttpError, isRedirect } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "#lib/api/index.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import {
  CONNECTION_ID,
  displayColumns,
  enumsBySchema,
  primaryKeyOf,
  readRows,
  sensitiveColumns,
  tableDetails,
} from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 4 task 22: the grid's server load.

vi.mock("#paraglide/runtime.js", async (original) => ({
  ...(await original<object>()),
  localizeHref: (href: string) => href,
}));

const { load } = await import("./+page.server.ts");

const WS = workspaces.owner.id;
const client = createApiClient({ baseUrl: "http://api.test" });

async function run(schema: string, table: string) {
  const cookies = { set: vi.fn(), get: vi.fn(), delete: vi.fn() };
  const event = {
    locals: { session: { client: () => client } },
    params: { workspaceId: WS, connectionId: CONNECTION_ID, schema, table },
    cookies,
  };
  try {
    const data = await load(event as never);
    return { data: data as Exclude<typeof data, void>, cookies, thrown: null as unknown };
  } catch (thrown) {
    return { data: null, cookies, thrown };
  }
}

function answers(table: string, overrides: { pk?: Response; detail?: Response } = {}) {
  const enumSchemasAsked: string[] = [];
  const firstPage: unknown[] = [];
  server.use(
    handle(
      op.getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet,
      () => overrides.pk ?? primaryKeyOf(table)
    ),
    handle(
      op.getTableApiV1SchemaConnectionIdTablesTableNameGet,
      () => overrides.detail ?? tableDetails[table]
    ),
    handle(
      op.getDisplayColumnsEndpointApiV1TablesConnectionIdDisplayColumnsGet,
      () => displayColumns
    ),
    handle(
      op.getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet,
      () => sensitiveColumns
    ),
    handle(op.listEnumsApiV1SchemaConnectionIdEnumsGet, ({ request }) => {
      const schema = new URL(request.url).searchParams.get("schema_name") ?? "";
      enumSchemasAsked.push(schema);
      return enumsBySchema[schema] ?? { enums: [], total: 0 };
    }),
    handle(
      op.fetchRowsEndpointApiV1TablesConnectionIdTableNameRowsQueryPost,
      async ({ request }) => {
        firstPage.push(await request.json());
        const rows = readRows(table);
        return {
          rows,
          total: rows.length,
          limit: 200,
          offset: 0,
          columns: [],
          lock_keys: rows.map(() => null),
        };
      }
    )
  );
  return { enumSchemasAsked, firstPage };
}

describe("grid load", () => {
  it.each([
    ["public", "Order-Items"],
    ["Weird-Schema", "users"],
    ["public", "users;drop"],
  ])("answers 404 for %s.%s without asking the API", async (schema, table) => {
    const { thrown } = await run(schema, table);
    expect(isHttpError(thrown) && thrown.status).toBe(404);
  });

  it("reads the key, structure, columns, the enums the columns name, and the first page", async () => {
    const asked = answers("users");
    const { data } = await run("public", "users");
    expect(data?.pk.ok && data.pk.data.pk_columns).toEqual(["id"]);
    expect(data?.enums.map((e: { name: string }) => e.name)).toEqual(["user_status"]);
    expect(data?.enumsComplete).toBe(true);
    expect(asked.enumSchemasAsked).toEqual(["public"]);
    // The first page is in key order, with the lock keys (D5, D7).
    expect(asked.firstPage).toEqual([
      {
        sort: [{ column: "id", direction: "asc" }],
        limit: 200,
        offset: 0,
        include_lock_keys: true,
      },
    ]);
    expect(data?.titleLead).toBe("users");
  });

  it("sends a table that is gone back to the list with a notice", async () => {
    answers("users", { detail: problem(404, { code: "TABLE_NOT_FOUND" }) });
    const { thrown, cookies } = await run("public", "users");
    expect(isRedirect(thrown) && thrown.location).toBe(
      `/w/${WS}/c/${CONNECTION_ID}/tables?schema=public`
    );
    expect(cookies.set).toHaveBeenCalledWith("notice", "table_not_found", expect.anything());
  });

  it("settles a 503 so the page renders the asleep state, not a 500", async () => {
    answers("users", {
      pk: problem(503, { code: "DATABASE_UNAVAILABLE" }),
      detail: problem(503, { code: "DATABASE_UNAVAILABLE" }),
    });
    const { data, thrown } = await run("public", "users");
    expect(thrown).toBeNull();
    expect(data?.pk).toEqual({ ok: false, status: 503 });
    expect(data?.detail).toEqual({ ok: false, status: 503 });
    expect(data?.firstPage).toEqual({ ok: false, status: 0 });
  });
});
