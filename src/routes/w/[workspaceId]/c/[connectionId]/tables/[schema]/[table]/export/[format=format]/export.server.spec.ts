import { isHttpError, isRedirect } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "#lib/api/index.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 4 task 58 (D22): one window of a table as a download, streamed through.

vi.mock("#paraglide/runtime.js", async (original) => ({
  ...(await original<object>()),
  localizeHref: (href: string) => href,
}));

// msw tees a mocked body and reads its copy through, so a body passed through untouched cannot be
// told apart under it. One test swaps the export call for a stub; the others use the real one.
const exportStub = vi.hoisted(() => ({ impl: null as null | ((...args: unknown[]) => unknown) }));
vi.mock("#lib/api/index.ts", async (original) => {
  const real = await original<typeof import("#lib/api/index.ts")>();
  return {
    ...real,
    exportTable: (...args: Parameters<typeof real.exportTable>) =>
      exportStub.impl ? exportStub.impl(...args) : real.exportTable(...args),
  };
});

const { GET } = await import("./+server.ts");

const WS = workspaces.owner.id;
const client = createApiClient({ baseUrl: "http://api.test" });
const GRID = `/w/${WS}/c/${CONNECTION_ID}/tables/public/users`;

async function run(
  query: string,
  options: { format?: "csv" | "json"; site?: string | null; table?: string } = {}
) {
  const cookies = { set: vi.fn(), get: vi.fn(), delete: vi.fn() };
  const format = options.format ?? "csv";
  const url = new URL(`http://console.test${GRID}/export/${format}${query}`);
  const headers = new Headers();
  if (options.site !== null) headers.set("sec-fetch-site", options.site ?? "same-origin");
  const event = {
    locals: { session: { client: () => client } },
    params: {
      workspaceId: WS,
      connectionId: CONNECTION_ID,
      schema: "public",
      table: options.table ?? "users",
      format,
    },
    url,
    request: new Request(url, { headers }),
    cookies,
  };
  try {
    return { response: await GET(event as never), cookies, thrown: null as unknown };
  } catch (thrown) {
    return { response: null, cookies, thrown };
  }
}

/** An upstream body of `count` chunks, made only as they are pulled. */
function lazyBody(count: number) {
  const state = { pulled: 0 };
  const stream = new ReadableStream<Uint8Array>({
    pull(controller) {
      state.pulled += 1;
      controller.enqueue(new TextEncoder().encode(`row ${state.pulled}\n`));
      if (state.pulled === count) controller.close();
    },
  });
  return { stream, state };
}

describe("the export route", () => {
  it("passes the body on unread, with the window upstream and in the file name", async () => {
    const { stream, state } = lazyBody(50);
    let asked: unknown[] = [];
    exportStub.impl = (...args) => {
      asked = args;
      return Promise.resolve(new Response(stream, { headers: { "content-type": "text/csv" } }));
    };
    try {
      const { response } = await run("?offset=1000&limit=500");
      expect(asked.slice(1, 4)).toEqual([
        { connectionId: CONNECTION_ID, schema: "public", table: "users" },
        "csv",
        { offset: 1000, limit: 500 },
      ]);
      expect(response!.headers.get("content-disposition")).toContain(
        'filename="users_1001-1500.csv"'
      );
      expect(response!.headers.get("cache-control")).toBe("no-store");
      expect(response!.headers.get("content-type")).toBe("text/csv");
      // The upstream stream itself, handed on before any of it was read past the first chunk.
      expect(response!.body).toBe(stream);
      expect(state.pulled).toBeLessThanOrEqual(1);
      const text = await response!.text();
      expect(text.split("\n").filter(Boolean)).toHaveLength(50);
    } finally {
      exportStub.impl = null;
    }
  });

  it("asks the export route for the window", async () => {
    let asked: URLSearchParams | null = null;
    server.use(
      handle(op.exportTableCsvApiV1TablesConnectionIdTableNameExportCsvGet, ({ request }) => {
        asked = new URL(request.url).searchParams;
        return new Response("id\n1\n", { headers: { "content-type": "text/csv" } });
      })
    );
    const { response } = await run("?offset=1000&limit=500");
    expect(asked!.get("offset")).toBe("1000");
    expect(asked!.get("limit")).toBe("500");
    expect(asked!.get("schema_name")).toBe("public");
    expect(await response!.text()).toBe("id\n1\n");
  });

  it("names the last window by where the table ends, never past the window", async () => {
    server.use(
      handle(
        op.exportTableCsvApiV1TablesConnectionIdTableNameExportCsvGet,
        () => new Response("x", { headers: { "content-type": "text/csv" } })
      )
    );
    const last = await run("?offset=20000&limit=10000&to=25000");
    expect(last.response!.headers.get("content-disposition")).toContain(
      'filename="users_20001-25000.csv"'
    );
    const outside = await run("?offset=0&limit=10&to=99");
    expect(outside.response!.headers.get("content-disposition")).toContain(
      'filename="users_1-10.csv"'
    );
  });

  it("names a whole table by the table alone", async () => {
    server.use(
      handle(
        op.exportTableJsonApiV1TablesConnectionIdTableNameExportJsonGet,
        () => new Response("[]", { headers: { "content-type": "application/json" } })
      )
    );
    const { response } = await run("?offset=0&limit=200&whole=1", { format: "json" });
    expect(response!.headers.get("content-disposition")).toContain('filename="users.json"');
  });

  it("refuses a cross-site request and one without the header", async () => {
    for (const site of ["cross-site", "same-site", null]) {
      const { thrown } = await run("?offset=0&limit=10", { site });
      expect(isHttpError(thrown) && thrown.status).toBe(403);
    }
  });

  it("refuses a window that is not whole numbers in range, and a name the routes refuse", async () => {
    for (const query of [
      "?offset=-1&limit=10",
      "?offset=1.5&limit=10",
      "?offset=0&limit=0",
      "?offset=0",
    ]) {
      const { thrown } = await run(query);
      expect(isHttpError(thrown) && thrown.status, query).toBe(400);
    }
    const { thrown } = await run("?offset=0&limit=10", { table: "users;drop" });
    expect(isHttpError(thrown) && thrown.status).toBe(404);
  });

  it("goes back to the grid with a notice when the export is refused or rate limited", async () => {
    server.use(
      handle(op.exportTableCsvApiV1TablesConnectionIdTableNameExportCsvGet, () =>
        problem(429, { code: "RATE_LIMITED" }, { retryAfter: 30 })
      )
    );
    const limited = await run("?offset=0&limit=10");
    expect(isRedirect(limited.thrown) && limited.thrown.location).toBe(GRID);
    expect(limited.cookies.set).toHaveBeenCalledWith(
      "notice",
      "export_rate_limited",
      expect.anything()
    );

    server.use(
      handle(op.exportTableCsvApiV1TablesConnectionIdTableNameExportCsvGet, () =>
        problem(403, { code: "INSUFFICIENT_ROLE" })
      )
    );
    const refused = await run("?offset=0&limit=10");
    expect(isRedirect(refused.thrown) && refused.thrown.location).toBe(GRID);
    expect(refused.cookies.set).toHaveBeenCalledWith("notice", "export_failed", expect.anything());
  });

  it("hands back a refused export's body unread instead of leaving it open", async () => {
    for (const status of [401, 429, 500]) {
      let cancelled = false;
      const body = new ReadableStream<Uint8Array>({
        cancel() {
          cancelled = true;
        },
      });
      exportStub.impl = () => Promise.resolve(new Response(body, { status }));
      try {
        const { thrown } = await run("?offset=0&limit=10");
        expect(isRedirect(thrown)).toBe(true);
        expect(cancelled).toBe(true);
      } finally {
        exportStub.impl = null;
      }
    }
  });
});
