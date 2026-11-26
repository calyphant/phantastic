import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { server } from "#lib/testing/api/server.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { signedInUser } from "#lib/testing/api/fixtures/users.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";

// Phase 4 task 15: the e2e mock's table routes, smoke-tested in process so a broken mock fails
// here instead of as a puzzling e2e timeout. The socket hub is replaced to record frames.

const frames: unknown[] = [];
vi.mock("../../../../e2e/mock-api/socket-hub.ts", () => ({
  emit: (_workspaceId: string, frame: unknown) => (frames.push(frame), 1),
  closeAll: () => 0,
  dropAll: () => {},
  snapshot: () => ({ open: 0, received: [] }),
}));

const { tableHandlers, resetTables } = await import("../../../../e2e/mock-api/table-handlers.ts");

const WS = workspaces.owner.id;
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const token = `${b64({ alg: "none" })}.${b64({ sub: signedInUser.id, workspace_id: WS })}.mock`;

const claimsOf = (request: { headers: Headers }) => {
  const payload = request.headers.get("authorization")?.split(".")[1];
  return payload ? JSON.parse(Buffer.from(payload, "base64url").toString()) : null;
};
beforeEach(() => {
  server.use(
    ...tableHandlers({ claimsOf, unauthorized: () => new Response(null, { status: 401 }) })
  );
});
afterEach(() => {
  resetTables();
  frames.length = 0;
});

const BASE = `http://mock.test/api/v1/tables/${CONNECTION_ID}`;
// The mock's answers are read loosely here: the shapes are checked by the assertions. Any path
// into an answer is allowed, and each step is again an answer to read further or compare.
interface Loose {
  [key: string]: Loose;
  [index: number]: Loose;
}
const json = async (response: Response): Promise<Loose> => response.json();
const call = (method: string, path: string, body?: unknown) =>
  fetch(`${BASE}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });

describe("table mock", () => {
  it("reads a page of big at offset 99,800 with its lock keys", async () => {
    const response = await call("POST", "/big/rows/query?schema_name=public", {
      offset: 99_800,
      limit: 200,
      sort: [{ column: "id", direction: "asc" }],
      include_lock_keys: true,
    });
    const page = await json(response);
    expect(page.total).toBe(100_000);
    expect(page.rows).toHaveLength(200);
    expect(page.rows[0]).toEqual({ id: "99801", label: "Row 99801" });
    expect(page.lock_keys[199]).toBe("100000");
  });

  it("claims, renews and releases a lock, sending both frames", async () => {
    const claim = await call("POST", "/users/rows/1/lock?schema_name=public&pk_column=id");
    expect(claim.status).toBe(200);
    expect(await json(claim)).toMatchObject({ conflict: false, pk_value: "1" });
    const renew = await call("PUT", "/users/rows/1/lock?schema_name=public&pk_column=id");
    expect(await json(renew)).toEqual({ renewed: true });
    const release = await call("DELETE", "/users/rows/1/lock?schema_name=public&pk_column=id");
    expect(await json(release)).toEqual({ released: true });
    expect(frames.map((f) => (f as { event: string; pk_value: string }).event)).toEqual([
      "row_lock_claimed",
      "row_lock_released",
    ]);
  });

  it("masks sensitive columns and refuses a filter on one", async () => {
    const read = await call("POST", "/users/rows/query?schema_name=public", { limit: 1 });
    expect((await json(read)).rows[0].ssn).toBe("••••••");
    const filtered = await call("POST", "/users/rows/query?schema_name=public", {
      filters: [{ column: "ssn", operator: "eq", value: "x" }],
    });
    expect(filtered.status).toBe(422);
    expect((await json(filtered)).code).toBe("SENSITIVE_COLUMN_QUERY");
  });

  it("refuses a stale row_version and sends table_rows_changed after a write", async () => {
    const stale = await call("PATCH", "/users/rows/1?schema_name=public&pk_column=id", {
      data: { age: 40 },
      row_version: { age: 1 },
      base_schema_epoch: 7,
    });
    expect(stale.status).toBe(409);
    expect((await json(stale)).code).toBe("STALE_ROW");
    const ok = await call("PATCH", "/users/rows/1?schema_name=public&pk_column=id", {
      data: { age: 40 },
      row_version: { age: 36 },
      base_schema_epoch: 7,
    });
    expect((await json(ok)).age).toBe(40);
    expect(frames).toMatchObject([{ event: "table_rows_changed", table_name: "users" }]);
  });

  it("binds a delete token to its preview and spends it once", async () => {
    const preview = await json(
      await call("POST", "/line_items/rows/delete?schema_name=public", {
        pk: { order_id: "10", sku: "A/1" },
        confirmed: false,
      })
    );
    const again = {
      pk: { order_id: "10", sku: "A/1" },
      confirmed: true,
      confirm_token: preview.confirm_token,
    };
    expect(
      (
        await call("POST", "/line_items/rows/delete?schema_name=public", {
          ...again,
          cascade: true,
        })
      ).status
    ).toBe(409);
    const fresh = await json(
      await call("POST", "/line_items/rows/delete?schema_name=public", {
        pk: { order_id: "10", sku: "A/1" },
        confirmed: false,
      })
    );
    const done = await call("POST", "/line_items/rows/delete?schema_name=public", {
      ...again,
      confirm_token: fresh.confirm_token,
    });
    expect(await json(done)).toMatchObject({ confirmed: true, deleted: true });
  });

  it("streams an export window", async () => {
    const response = await call("GET", "/big/export/csv?schema_name=public&offset=99998&limit=10");
    expect(response.headers.get("content-disposition")).toContain("big.csv");
    expect(await response.text()).toBe('id,label\n"99999","Row 99999"\n"100000","Row 100000"\n');
  });
});
