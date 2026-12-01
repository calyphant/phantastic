import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import * as api from "#lib/api/index.ts";
import type { SqlPreviewResponse } from "#lib/api/generated/types.gen.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 5 task 8: each schema write's method, path, query and body. No body carries
// `save_as_migration`, and the drops send every option in the body and nothing in the query (D11).

const client = api.createApiClient({ baseUrl: "http://api.test" });
const call = { client, connectionId: CONNECTION_ID };
const C = CONNECTION_ID;

const answer: SqlPreviewResponse = {
  dry_run: true,
  sql: ["SELECT 1"],
  risk_level: "normal",
  risk_reasons: [],
  status: null,
  current_schema_epoch: 7,
};

interface Seen {
  method: string;
  path: string;
  search: string;
  body: Record<string, unknown> | null;
}
let seen: Seen[] = [];

beforeEach(() => {
  seen = [];
  server.use(
    http.all("*/api/v1/schema/*", async ({ request }) => {
      const url = new URL(request.url);
      const text = await request.text();
      seen.push({
        method: request.method,
        path: decodeURIComponent(url.pathname.replace(/^\/api\/v1\/schema/, "")),
        search: url.search,
        body: text ? (JSON.parse(text) as Record<string, unknown>) : null,
      });
      return HttpResponse.json(answer);
    })
  );
});

const flow = { dry_run: true, base_schema_epoch: 7, schema_name: "public" } as const;
const last = () => seen[seen.length - 1];

describe("schema writes", () => {
  it.each<[string, () => Promise<unknown>, string, string, Record<string, unknown>]>([
    [
      "create table",
      () => api.createTable(call, { ...flow, table_name: "t", columns: [] }),
      "POST",
      `/${C}/tables`,
      { table_name: "t" },
    ],
    [
      "rename table",
      () => api.renameTable(call, "t", { ...flow, new_name: "u" }),
      "PATCH",
      `/${C}/tables/t/rename`,
      { new_name: "u" },
    ],
    [
      "table comment",
      () => api.setTableComment(call, "t", { ...flow, comment: "" }),
      "PUT",
      `/${C}/tables/t/comment`,
      { comment: "" },
    ],
    [
      "drop table",
      () => api.dropTable(call, "t", flow),
      "DELETE",
      `/${C}/tables/t`,
      { cascade: false, dry_run: true },
    ],
    [
      "add column",
      () =>
        api.addColumn(call, { ...flow, table_name: "t", column: { name: "c", data_type: "text" } }),
      "POST",
      `/${C}/columns`,
      { table_name: "t" },
    ],
    [
      "alter column",
      () =>
        api.alterColumn(call, { ...flow, table_name: "t", column_name: "c", set_nullable: false }),
      "PUT",
      `/${C}/tables/t/columns/c`,
      { column_name: "c", set_nullable: false },
    ],
    [
      "column comment",
      () => api.setColumnComment(call, "t", "c", { ...flow, comment: "x" }),
      "PUT",
      `/${C}/tables/t/columns/c/comment`,
      { comment: "x" },
    ],
    [
      "drop column",
      () => api.dropColumn(call, { ...flow, table_name: "t", column_name: "c" }),
      "DELETE",
      `/${C}/columns`,
      { cascade: false },
    ],
    [
      "create index",
      () =>
        api.createIndex(call, {
          ...flow,
          table_name: "t",
          concurrently: true,
          index: { name: "i", columns: ["c"], concurrently: true },
        }),
      "POST",
      `/${C}/indexes`,
      { concurrently: true },
    ],
    [
      "rename index",
      () => api.renameIndex(call, "i", { ...flow, new_name: "j" }),
      "PATCH",
      `/${C}/indexes/i/rename`,
      { new_name: "j" },
    ],
    [
      "drop index",
      () => api.dropIndex(call, "i", flow),
      "DELETE",
      `/${C}/indexes/i`,
      { dry_run: true },
    ],
    [
      "add primary key",
      () => api.addPrimaryKey(call, { ...flow, table: "t", name: "t_pkey", columns: ["id"] }),
      "POST",
      `/${C}/constraints/pk`,
      { name: "t_pkey" },
    ],
    [
      "add unique",
      () => api.addUnique(call, { ...flow, table: "t", name: "u", columns: ["c"] }),
      "POST",
      `/${C}/constraints/unique`,
      { name: "u" },
    ],
    [
      "add check",
      () =>
        api.addCheck(call, {
          ...flow,
          table: "t",
          name: "k",
          column_name: "c",
          constraint: { operator: ">", value: 0 } as never,
        }),
      "POST",
      `/${C}/constraints/check`,
      { name: "k" },
    ],
    [
      "add foreign key",
      () =>
        api.addForeignKey(call, {
          ...flow,
          table: "t",
          name: "f",
          columns: ["u"],
          ref_table: "users",
          ref_columns: ["id"],
        }),
      "POST",
      `/${C}/constraints/fk`,
      { name: "f" },
    ],
    [
      "alter foreign key",
      () =>
        api.alterForeignKey(call, {
          ...flow,
          table: "t",
          constraint_name: "f",
          columns: ["u"],
          ref_table: "users",
          ref_columns: ["id"],
          on_delete: "CASCADE",
        }),
      "PUT",
      `/${C}/constraints/fk/f`,
      { constraint_name: "f" },
    ],
    [
      "rename foreign key",
      () => api.renameForeignKey(call, { ...flow, table: "t", old_name: "f", new_name: "g" }),
      "PATCH",
      `/${C}/constraints/fk/f/rename`,
      { old_name: "f" },
    ],
    [
      "drop constraint",
      () => api.dropConstraint(call, "k", { ...flow, table: "t" }),
      "DELETE",
      `/${C}/constraints/k`,
      { cascade: false },
    ],
    [
      "enable RLS",
      () => api.setRls(call, "enable", "t", flow),
      "POST",
      `/${C}/tables/t/rls/enable`,
      { dry_run: true },
    ],
    [
      "stop forcing RLS",
      () => api.setRls(call, "no_force", "t", flow),
      "POST",
      `/${C}/tables/t/rls/no-force`,
      { dry_run: true },
    ],
    [
      "create policy",
      () => api.createPolicy(call, "t", { ...flow, policy: { name: "p" } as never }),
      "POST",
      `/${C}/tables/t/policies`,
      { policy: { name: "p" } },
    ],
    [
      "alter policy",
      () => api.alterPolicy(call, "t", "p", { ...flow, roles: [] }),
      "PATCH",
      `/${C}/tables/t/policies/p`,
      { roles: [] },
    ],
    [
      "drop policy",
      () => api.dropPolicy(call, "t", "p", flow),
      "DELETE",
      `/${C}/tables/t/policies/p`,
      { dry_run: true },
    ],
    [
      "grant",
      () =>
        api.grantPrivilege(call, { ...flow, table: "t", grantee: "anon", privilege: "MAINTAIN" }),
      "POST",
      `/${C}/grants`,
      { privilege: "MAINTAIN" },
    ],
    [
      "revoke",
      () =>
        api.revokePrivilege(call, { ...flow, table: "t", grantee: "anon", privilege: "SELECT" }),
      "DELETE",
      `/${C}/grants`,
      { grantee: "anon" },
    ],
    [
      "create trigger",
      () =>
        api.createTrigger(call, "t", {
          ...flow,
          name: "tr",
          timing: "BEFORE",
          events: ["UPDATE"],
          function_name: "f",
        }),
      "POST",
      `/${C}/tables/t/triggers`,
      { name: "tr" },
    ],
    [
      "alter trigger",
      () => api.alterTrigger(call, "t", "tr", { ...flow, enable_state: "disabled" }),
      "PATCH",
      `/${C}/tables/t/triggers/tr`,
      { enable_state: "disabled" },
    ],
    [
      "drop trigger",
      () => api.dropTrigger(call, "t", "tr", flow),
      "DELETE",
      `/${C}/tables/t/triggers/tr`,
      { cascade: false },
    ],
    [
      "create enum",
      () => api.createEnum(call, { ...flow, name: "e", values: ["a"] }),
      "POST",
      `/${C}/enums`,
      { values: ["a"] },
    ],
    [
      "add enum value",
      () => api.addEnumValue(call, "e", { ...flow, value: "b", after: "a" }),
      "POST",
      `/${C}/enums/e/values`,
      { after: "a" },
    ],
    [
      "rename enum value",
      () => api.renameEnumValue(call, "e", { ...flow, old_value: "a", new_value: "z" }),
      "PATCH",
      `/${C}/enums/e/values`,
      { new_value: "z" },
    ],
    [
      "drop enum",
      () => api.dropEnum(call, "e", flow),
      "DELETE",
      `/${C}/enums/e`,
      { cascade: false },
    ],
    [
      "create sequence",
      () =>
        api.createSequence(call, {
          ...flow,
          name: "s",
          data_type: "bigint",
          max_value: "9223372036854775807",
        }),
      "POST",
      `/${C}/sequences`,
      { max_value: "9223372036854775807" },
    ],
    [
      "drop sequence",
      () => api.dropSequence(call, "s", flow),
      "DELETE",
      `/${C}/sequences/s`,
      { cascade: false },
    ],
  ])("%s", async (_name, run, method, path, expected) => {
    await run();
    const request = last();
    expect(request.method).toBe(method);
    expect(request.path).toBe(path);
    expect(request.search).toBe("");
    expect(request.body).toMatchObject({ ...expected, schema_name: "public" });
    expect(request.body).not.toHaveProperty("save_as_migration");
  });

  it("alters a sequence with the schema in the query, its only query option", async () => {
    await api.alterSequence(call, "sales", "s", { dry_run: true, increment: "2" });
    expect(last()).toMatchObject({
      method: "PATCH",
      path: `/${C}/sequences/s`,
      search: "?schema_name=sales",
    });
    expect(last().body).toEqual({ dry_run: true, increment: "2" });
  });

  it("sends only the top-level concurrently for an index (D17)", async () => {
    await api.createIndex(call, {
      ...flow,
      table_name: "t",
      concurrently: true,
      index: { name: "i", columns: ["c"], concurrently: true },
    });
    expect(last().body?.index).not.toHaveProperty("concurrently");
  });

  it("never sends save_as_migration, even when an untyped caller sets it", async () => {
    await api.renameTable(call, "t", { ...flow, new_name: "u", save_as_migration: true } as never);
    expect(last().body).not.toHaveProperty("save_as_migration");
  });

  it("never sends table_foreign_keys on a new table (D22)", async () => {
    await api.createTable(call, { ...flow, table_name: "t", table_foreign_keys: [] });
    expect(last().body).not.toHaveProperty("table_foreign_keys");
  });

  it("refuses a body without its schema at compile time", () => {
    // @ts-expect-error every body names its schema.
    const run = () => api.renameTable(call, "t", { dry_run: true, new_name: "u" });
    expect(typeof run).toBe("function");
  });
});
