import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it } from "vitest";
import {
  createApiClient,
  diffAgainstBackup,
  diffAgainstSql,
  disableExtension,
  enableExtension,
  getDiffJob,
  getExtension,
  listExtensions,
  saveDiffAsMigration,
  startConnectionDiff,
} from "#lib/api/index.ts";
import type { DiffJobResponse } from "#lib/api/generated/types.gen.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 5 task 9: the compare jobs, saving a diff, and the extensions catalogue and changes.

const client = createApiClient({ baseUrl: "http://api.test" });
const C = CONNECTION_ID;
const OTHER = "55555555-5555-4555-8555-555555555555";
const job: DiffJobResponse = { job_id: "j1", status: "PENDING", result: null, error: null };

interface Seen {
  method: string;
  path: string;
  search: string;
  type: string | null;
  body: unknown;
}
let seen: Seen[] = [];
let reply: unknown = job;

beforeEach(() => {
  seen = [];
  reply = job;
  server.use(
    http.all("*/api/v1/*", async ({ request }) => {
      const url = new URL(request.url);
      const type = request.headers.get("content-type");
      const body = type?.startsWith("multipart/")
        ? Object.fromEntries((await request.formData()).entries())
        : await request.text().then((t) => (t ? JSON.parse(t) : null));
      seen.push({ method: request.method, path: url.pathname, search: url.search, type, body });
      return HttpResponse.json(reply as never, { status: request.method === "POST" ? 202 : 200 });
    })
  );
});

describe("compare", () => {
  it("starts a connection diff with this connection as the source", async () => {
    expect((await startConnectionDiff(client, C, OTHER, "public")).job_id).toBe("j1");
    expect(seen[0]).toMatchObject({
      method: "POST",
      path: "/api/v1/schema/diff",
      body: { source_connection_id: C, target_connection_id: OTHER, schema_name: "public" },
    });
  });

  it("diffs against pasted SQL", async () => {
    await diffAgainstSql(client, C, { schema_name: "public", schema_sql: "CREATE TABLE t ();" });
    expect(seen[0]).toMatchObject({
      path: `/api/v1/schema/${C}/diff-against-sql`,
      body: { schema_sql: "CREATE TABLE t ();" },
    });
  });

  it("uploads a backup as multipart with its labels", async () => {
    const file = new File([new Uint8Array([31, 139])], "backup.gz", { type: "application/gzip" });
    await diffAgainstBackup(client, C, {
      schema_name: "public",
      backup_file: file,
      calyph_label: "Nightly",
      live_label: "Production",
    });
    const sent = seen[0];
    expect(sent.path).toBe(`/api/v1/schema/${C}/diff-against-calyph`);
    expect(sent.type).toMatch(/^multipart\/form-data/);
    const body = sent.body as Record<string, unknown>;
    expect(body.calyph_label).toBe("Nightly");
    expect(body.schema_name).toBe("public");
    expect((body.backup_file as File).name).toBe("backup.gz");
  });

  it("reads a job", async () => {
    await getDiffJob(client, "j1");
    expect(seen[0]).toMatchObject({ method: "GET", path: "/api/v1/schema/diff/j1/status" });
  });

  it("saves a diff as a migration with no down script", async () => {
    reply = { migration_id: "m", version: "1", has_conflict: false };
    await saveDiffAsMigration(client, C, { label: "Match staging", up_sql: "ALTER TABLE t;" });
    expect(seen[0].body).toEqual({
      label: "Match staging",
      up_sql: "ALTER TABLE t;",
      down_sql: null,
    });
  });
});

describe("extensions", () => {
  it("reads the catalogue and one extension", async () => {
    reply = { extensions: [], installed_count: 0, total_available: 0 };
    await listExtensions(client, C);
    reply = { name: "postgis", display_name: "PostGIS", installed: false };
    await getExtension(client, C, "postgis");
    expect(seen.map((s) => s.path)).toEqual([
      `/api/v1/extensions/${C}`,
      `/api/v1/extensions/${C}/postgis`,
    ]);
  });

  it("enables into a named schema, and removes with cascade in the body, never the query", async () => {
    reply = { status: "applied" };
    await enableExtension(client, C, { name: "postgis", schema_name: "extensions", dry_run: true });
    await disableExtension(client, C, "postgis", { cascade: false, dry_run: true });
    expect(seen[0]).toMatchObject({
      method: "POST",
      body: { name: "postgis", schema_name: "extensions" },
    });
    expect(seen[1]).toMatchObject({
      method: "DELETE",
      path: `/api/v1/extensions/${C}/postgis`,
      search: "",
      body: { cascade: false, dry_run: true },
    });
  });
});
