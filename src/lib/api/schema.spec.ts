import { describe, expect, it } from "vitest";
import { createApiClient, getTableDetail, listEnums, listSchemas } from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  enumsBySchema,
  schemaNames,
  tableDetails,
} from "#lib/testing/api/fixtures/tables.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 4 task 1: the schema-editor reads the table editor needs, each naming its schema.

const client = createApiClient({ baseUrl: "http://api.test" });

describe("schema reads", () => {
  it("lists the schemas", async () => {
    server.use(
      handle(op.listSchemasApiV1SchemaConnectionIdSchemasGet, ({ params }) => {
        expect(params.connection_id).toBe(CONNECTION_ID);
        return { schemas: [...schemaNames] };
      })
    );
    expect((await listSchemas(client, CONNECTION_ID)).schemas).toEqual([...schemaNames]);
  });

  it("reads one table's detail in the named schema", async () => {
    const seen: string[] = [];
    server.use(
      handle(op.getTableApiV1SchemaConnectionIdTablesTableNameGet, ({ request, params }) => {
        seen.push(`${String(params.table_name)}?${new URL(request.url).search}`);
        return tableDetails.invoices;
      })
    );
    const detail = await getTableDetail(client, CONNECTION_ID, "sales", "invoices");
    expect(detail.name).toBe("invoices");
    expect(seen).toEqual(["invoices??schema_name=sales"]);
  });

  it("lists the enums of one schema", async () => {
    let query = "";
    server.use(
      handle(op.listEnumsApiV1SchemaConnectionIdEnumsGet, ({ request }) => {
        query = new URL(request.url).search;
        return enumsBySchema.public;
      })
    );
    const enums = await listEnums(client, CONNECTION_ID, "public");
    expect(enums.enums[0].values).toEqual(["active", "suspended", "invited"]);
    expect(query).toBe("?schema_name=public");
  });

  it("refuses a call without the schema at compile time", () => {
    // @ts-expect-error the schema name is required: the route's `public` default is wrong elsewhere.
    const call = () => listEnums(client, CONNECTION_ID);
    expect(typeof call).toBe("function");
  });
});
