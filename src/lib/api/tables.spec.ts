import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  bulkDelete,
  bulkUpdate,
  claimLock,
  createApiClient,
  deleteRow,
  exportTable,
  getDisplayColumns,
  getPrimaryKey,
  getSensitiveColumns,
  insertRow,
  listLocks,
  listTables,
  queryRows,
  releaseLock,
  renewLock,
  setDisplayColumn,
  setSensitiveColumns,
  updateRow,
  type RowAddress,
  type TableRef,
} from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  displayColumns,
  otherHolder,
  primaryKeyOf,
  sensitiveColumns,
  tableLists,
  readRows,
} from "#lib/testing/api/fixtures/tables.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 4 tasks 2 and 3: every table route sends the documented method, path, query and body.
// The handlers come from the generated operations, so a match proves the route (C2).

const client = createApiClient({ baseUrl: "http://api.test" });
const users: TableRef = { connectionId: CONNECTION_ID, schema: "public", table: "users" };
const lineItems: TableRef = { ...users, table: "line_items" };
const epochs = { base_schema_epoch: 7, base_table_epoch: 3 };

const path: RowAddress = { kind: "path", pkColumn: "id", pkValue: "42" };
const body: RowAddress = { kind: "body", pk: { order_id: "10", sku: "A/1" } };

interface Seen {
  method: string;
  path: string;
  query: Record<string, string>;
  body: unknown;
}

/** Every request to the API host, recorded and answered with what `answer` returns. */
function record(answer: (seen: Seen) => unknown = () => ({})) {
  const seen: Seen[] = [];
  server.use(
    http.all("http://api.test/*", async ({ request }) => {
      const url = new URL(request.url);
      const text = await request.text();
      const entry: Seen = {
        method: request.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        body: text ? JSON.parse(text) : null,
      };
      seen.push(entry);
      return HttpResponse.json(answer(entry) as never);
    })
  );
  return seen;
}

const T = `/api/v1/tables/${CONNECTION_ID}`;

describe("table reads", () => {
  it("lists tables with the schema always sent", async () => {
    server.use(
      handle(op.listTablesApiV1TablesConnectionIdGet, ({ request }) => {
        expect(new URL(request.url).searchParams.get("schema_name")).toBe("sales");
        return { tables: tableLists.sales };
      })
    );
    expect((await listTables(client, CONNECTION_ID, "sales")).tables[0].table_name).toBe(
      "invoices"
    );
  });

  it("reads the key, locks, display and sensitive columns", async () => {
    const queries: (string | null)[] = [];
    server.use(
      handle(op.getPrimaryKeyApiV1TablesConnectionIdTableNamePkGet, ({ request }) => {
        queries.push(new URL(request.url).searchParams.get("schema_name"));
        return primaryKeyOf("users");
      }),
      handle(op.listRowLocksEndpointApiV1TablesConnectionIdTableNameLocksGet, ({ request }) => {
        queries.push(new URL(request.url).searchParams.get("schema_name"));
        return { locks: [otherHolder] };
      }),
      handle(
        op.getDisplayColumnsEndpointApiV1TablesConnectionIdDisplayColumnsGet,
        () => displayColumns
      ),
      handle(
        op.getSensitiveColumnsEndpointApiV1TablesConnectionIdSensitiveColumnsGet,
        () => sensitiveColumns
      )
    );
    expect((await getPrimaryKey(client, users)).pk_columns).toEqual(["id"]);
    expect((await listLocks(client, users)).locks[0].user_email).toBe("grace@example.com");
    expect((await getDisplayColumns(client, CONNECTION_ID)).display_columns).toEqual({
      "public.users": "email",
    });
    expect(
      (await getSensitiveColumns(client, CONNECTION_ID)).sensitive_columns["public.users"]
    ).toEqual(["ssn"]);
    expect(queries).toEqual(["public", "public"]);
  });

  it("queries rows and reads lock keys in row order", async () => {
    const seen = record(() => ({
      rows: readRows("users"),
      lock_keys: ["1", "9007199254740993", "3"],
      total: 3,
      columns: ["id"],
      limit: 200,
      offset: 0,
    }));
    const page = await queryRows(
      client,
      users,
      { limit: 200, offset: 0, sort: [{ column: "id", direction: "asc" }] },
      { lockKeys: true }
    );
    expect(page.lock_keys).toEqual(["1", "9007199254740993", "3"]);
    expect(page.rows[1].id).toBe("9007199254740993");
    expect(seen).toEqual([
      {
        method: "POST",
        path: `${T}/users/rows/query`,
        query: { schema_name: "public" },
        body: {
          limit: 200,
          offset: 0,
          sort: [{ column: "id", direction: "asc" }],
          include_lock_keys: true,
        },
      },
    ]);
  });
});

describe("row writes, per address kind (D8)", () => {
  it("inserts with only the given columns and the epochs", async () => {
    const seen = record(() => ({ id: "4" }));
    await insertRow(client, users, { email: "new@example.com" }, epochs);
    expect(seen[0]).toMatchObject({
      method: "POST",
      path: `${T}/users/rows`,
      query: { schema_name: "public" },
      body: { ...epochs, data: { email: "new@example.com" } },
    });
  });

  it("updates on the path route with pk_column always sent", async () => {
    const seen = record();
    const update = { data: { age: 37 }, row_version: { id: "42", age: 36 } };
    await updateRow(client, users, path, update, epochs);
    expect(seen[0]).toMatchObject({
      method: "PATCH",
      path: `${T}/users/rows/42`,
      query: { schema_name: "public", pk_column: "id" },
      body: { ...epochs, ...update },
    });
  });

  it("updates on the body route with the full key", async () => {
    const seen = record();
    const update = { data: { qty: 3 }, row_version: { order_id: "10", sku: "A/1", qty: 2 } };
    await updateRow(client, lineItems, body, update, epochs);
    expect(seen[0]).toMatchObject({
      method: "PATCH",
      path: `${T}/line_items/rows`,
      query: { schema_name: "public" },
      body: { ...epochs, ...update, pk: { order_id: "10", sku: "A/1" } },
    });
  });

  it("deletes on the path route with its options in the query", async () => {
    const seen = record(() => ({ confirmed: false, confirm_token: "t" }));
    await deleteRow(client, users, path, { confirmed: false, cascade: true }, epochs);
    await deleteRow(
      client,
      users,
      path,
      { confirmed: true, cascade: true, confirm_token: "t" },
      epochs
    );
    expect(seen.map((s) => [s.method, s.path, s.query, s.body])).toEqual([
      [
        "DELETE",
        `${T}/users/rows/42`,
        {
          schema_name: "public",
          pk_column: "id",
          base_schema_epoch: "7",
          base_table_epoch: "3",
          confirmed: "false",
          cascade: "true",
        },
        null,
      ],
      [
        "DELETE",
        `${T}/users/rows/42`,
        {
          schema_name: "public",
          pk_column: "id",
          base_schema_epoch: "7",
          base_table_epoch: "3",
          confirmed: "true",
          cascade: "true",
          confirm_token: "t",
        },
        null,
      ],
    ]);
  });

  it("deletes on the body route with the key in the body", async () => {
    const seen = record(() => ({ confirmed: false }));
    await deleteRow(client, lineItems, body, { confirmed: false, cascade: false }, epochs);
    expect(seen[0]).toMatchObject({
      method: "POST",
      path: `${T}/line_items/rows/delete`,
      query: { schema_name: "public" },
      body: { ...epochs, confirmed: false, cascade: false, pk: { order_id: "10", sku: "A/1" } },
    });
  });

  it("claims, renews and releases on the path routes", async () => {
    const seen = record(() => ({}));
    await claimLock(client, users, path);
    await renewLock(client, users, path, "42");
    await releaseLock(client, users, path, "42");
    expect(seen.map((s) => [s.method, s.path, s.query, s.body])).toEqual([
      ["POST", `${T}/users/rows/42/lock`, { schema_name: "public", pk_column: "id" }, null],
      ["PUT", `${T}/users/rows/42/lock`, { schema_name: "public", pk_column: "id" }, null],
      ["DELETE", `${T}/users/rows/42/lock`, { schema_name: "public", pk_column: "id" }, null],
    ]);
  });

  it("marks the pagehide release keepalive, so it outlives the page (D12)", async () => {
    // Read off the Request itself: msw rebuilds the request it hands a handler without the flag.
    const flags: boolean[] = [];
    const spy = createApiClient({
      baseUrl: "http://api.test",
      fetch: (input) => {
        flags.push((input as Request).keepalive);
        return Promise.resolve(Response.json({ released: true }));
      },
    });
    await releaseLock(spy, users, path, "42", { keepalive: true });
    await releaseLock(spy, lineItems, body, '["10", "A/1"]', { keepalive: true });
    await releaseLock(spy, users, path, "42");
    expect(flags).toEqual([true, true, false]);
  });

  it("claims with the key and renews and releases with the claim's pk_value on the body routes", async () => {
    const claimed = '["10", "A/1"]';
    const seen = record(() => ({}));
    await claimLock(client, lineItems, body);
    await renewLock(client, lineItems, body, claimed);
    await releaseLock(client, lineItems, body, claimed);
    expect(seen.map((s) => [s.method, s.path, s.body])).toEqual([
      ["POST", `${T}/line_items/rows/lock`, { pk: { order_id: "10", sku: "A/1" } }],
      ["PUT", `${T}/line_items/rows/lock`, { pk_value: claimed }],
      ["DELETE", `${T}/line_items/rows/lock`, { pk_value: claimed }],
    ]);
  });

  it("sends bulk delete and bulk update with the epochs", async () => {
    const seen = record(() => ({ confirmed: false }));
    await bulkDelete(client, users, { pk_column: "id", pk_values: ["1", "3"] }, epochs);
    await bulkUpdate(
      client,
      lineItems,
      {
        pk_columns: ["order_id", "sku"],
        rows: [{ order_id: "10", sku: "A/1", qty: 5, __version__: { qty: 2 } }],
      },
      epochs
    );
    expect(seen.map((s) => [s.path, s.body])).toEqual([
      [`${T}/users/rows/bulk-delete`, { ...epochs, pk_column: "id", pk_values: ["1", "3"] }],
      [
        `${T}/line_items/rows/bulk-update`,
        {
          ...epochs,
          pk_columns: ["order_id", "sku"],
          rows: [{ order_id: "10", sku: "A/1", qty: 5, __version__: { qty: 2 } }],
        },
      ],
    ]);
  });

  it("sets the display column and the sensitive list with schema and table in the body", async () => {
    const seen = record(() => ({}));
    await setDisplayColumn(client, users, "email");
    await setSensitiveColumns(client, users, ["ssn", "age"]);
    expect(seen.map((s) => [s.method, s.path, s.body])).toEqual([
      [
        "PUT",
        `${T}/display-columns`,
        { schema_name: "public", table_name: "users", column: "email" },
      ],
      [
        "PUT",
        `${T}/sensitive-columns`,
        { schema_name: "public", table_name: "users", columns: ["ssn", "age"] },
      ],
    ]);
  });

  it("asks for one export window and hands back the response unread", async () => {
    let query: Record<string, string> = {};
    server.use(
      http.get(`http://api.test${T}/users/export/csv`, ({ request }) => {
        query = Object.fromEntries(new URL(request.url).searchParams);
        return new HttpResponse("id\n1\n", {
          headers: { "content-type": "text/csv", "content-disposition": "attachment" },
        });
      })
    );
    const response = await exportTable(client, users, "csv", { offset: 5000, limit: 5000 });
    expect(query).toEqual({ schema_name: "public", offset: "5000", limit: "5000" });
    expect(response.bodyUsed).toBe(false);
    expect(await response.text()).toBe("id\n1\n");
  });

  it("sends no idempotency key: none of these routes is idempotent (C14)", async () => {
    const headers: string[] = [];
    server.use(
      http.all("http://api.test/*", ({ request }) => {
        headers.push(...request.headers.keys());
        return HttpResponse.json({});
      })
    );
    await updateRow(client, users, path, { data: { age: 1 }, row_version: {} }, epochs);
    expect(headers).not.toContain("idempotency-key");
  });
});
