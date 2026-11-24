import { describe, expect, it } from "vitest";
import { clampAuditLimit, createApiClient, listAudit } from "#lib/api/index.ts";
import { auditFor, workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// `GET /audit` has no total: more exists while a page comes back full (task 6, D2).

const client = createApiClient({ baseUrl: "http://api.test" });
const ALL = auditFor(workspaces.owner.id, "44444444-4444-4444-8444-444444444444");

function serve() {
  const queries: URLSearchParams[] = [];
  server.use(
    handle(op.listWorkspaceAuditApiV1AuditGet, ({ request }) => {
      const q = new URL(request.url).searchParams;
      queries.push(q);
      const limit = Number(q.get("limit"));
      const offset = Number(q.get("offset"));
      return { entries: ALL.slice(offset, offset + limit), limit, offset };
    })
  );
  return queries;
}

describe("listAudit", () => {
  it("says there may be more after a full page, and not after a short one", async () => {
    serve();
    const first = await listAudit(client, { limit: 100 });
    expect(first.entries).toHaveLength(100);
    expect(first.hasMore).toBe(true);
    const last = await listAudit(client, { limit: 100, offset: 200 });
    expect(last.entries).toHaveLength(30);
    expect(last.hasMore).toBe(false);
  });

  it("sends only the filters that are set, as exact values", async () => {
    const queries = serve();
    await listAudit(client, { action: "connection.create", actor_id: null, since: "" });
    expect(Object.fromEntries(queries[0]!)).toEqual({
      action: "connection.create",
      limit: "100",
      offset: "0",
    });
  });

  it.each([
    [0, 1],
    [500, 200],
    [37, 37],
    [Number.NaN, 1],
  ])("clamps a limit of %d to %d", async (limit, sent) => {
    expect(clampAuditLimit(limit)).toBe(sent);
    const queries = serve();
    await listAudit(client, { limit });
    expect(queries[0]!.get("limit")).toBe(String(sent));
  });
});
