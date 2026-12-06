import { isHttpError, isRedirect } from "@sveltejs/kit";
import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "#lib/api/index.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { workspaces } from "#lib/testing/api/fixtures/teams.ts";
import { handle, op, problem } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

// Phase 5 task 38 (D24): the whole schema as a `.sql` download, streamed through.

vi.mock("#paraglide/runtime.js", async (original) => ({
  ...(await original<object>()),
  localizeHref: (href: string) => href,
}));

// msw tees a mocked body and reads its copy, so a body passed through untouched cannot be told
// apart under it. One test swaps the export call for a stub; the others use the real one.
const exportStub = vi.hoisted(() => ({ impl: null as null | ((...args: unknown[]) => unknown) }));
vi.mock("#lib/api/index.ts", async (original) => {
  const real = await original<typeof import("#lib/api/index.ts")>();
  return {
    ...real,
    exportSchemaSql: (...args: Parameters<typeof real.exportSchemaSql>) =>
      exportStub.impl ? exportStub.impl(...args) : real.exportSchemaSql(...args),
  };
});

const { GET } = await import("./+server.ts");

const WS = workspaces.owner.id;
const client = createApiClient({ baseUrl: "http://api.test" });
const LIST = `/w/${WS}/c/${CONNECTION_ID}/schema/public`;

async function run(options: { site?: string | null; schema?: string } = {}) {
  const cookies = { set: vi.fn(), get: vi.fn(), delete: vi.fn() };
  const schema = options.schema ?? "public";
  const url = new URL(`http://console.test/w/${WS}/c/${CONNECTION_ID}/schema/${schema}/export.sql`);
  const headers = new Headers();
  if (options.site !== null) headers.set("sec-fetch-site", options.site ?? "same-origin");
  const event = {
    locals: { session: { client: () => client } },
    params: { workspaceId: WS, connectionId: CONNECTION_ID, schema },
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

describe("the schema export route", () => {
  it("passes the body on unread, with the upstream's type and file name", async () => {
    const state = { pulled: 0 };
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        state.pulled += 1;
        controller.enqueue(new TextEncoder().encode(`CREATE TABLE t${state.pulled} ();\n`));
        if (state.pulled === 40) controller.close();
      },
    });
    let asked: unknown[] = [];
    exportStub.impl = (...args) => {
      asked = args;
      return Promise.resolve(
        new Response(stream, {
          headers: {
            "content-type": "application/sql",
            "content-disposition": 'attachment; filename="public_schema.sql"',
          },
        })
      );
    };
    try {
      const { response } = await run();
      expect(asked.slice(1, 3)).toEqual([CONNECTION_ID, "public"]);
      expect(response!.headers.get("content-type")).toBe("application/sql");
      expect(response!.headers.get("content-disposition")).toBe(
        'attachment; filename="public_schema.sql"'
      );
      expect(response!.headers.get("cache-control")).toBe("no-store");
      // The upstream stream itself, handed on before any of it was read past the first chunk.
      expect(response!.body).toBe(stream);
      expect(state.pulled).toBeLessThanOrEqual(1);
      expect((await response!.text()).split("\n").filter(Boolean)).toHaveLength(40);
    } finally {
      exportStub.impl = null;
    }
  });

  it("asks for the schema by name, and names the file after it when the upstream does not", async () => {
    let asked: URLSearchParams | null = null;
    server.use(
      handle(op.exportSchemaSqlApiV1SchemaConnectionIdExportGet, ({ request }) => {
        asked = new URL(request.url).searchParams;
        return new Response("CREATE SCHEMA public;\n", {
          headers: { "content-type": "application/sql" },
        });
      })
    );
    const { response } = await run();
    expect(asked!.get("schema_name")).toBe("public");
    expect(response!.headers.get("content-disposition")).toBe('attachment; filename="public.sql"');
    expect(await response!.text()).toBe("CREATE SCHEMA public;\n");
  });

  it("refuses a cross-site request, one without the header, and a name the routes refuse", async () => {
    for (const site of ["cross-site", "same-site", null]) {
      const { thrown } = await run({ site });
      expect(isHttpError(thrown) && thrown.status).toBe(403);
    }
    const { thrown } = await run({ schema: "Weird-Schema" });
    expect(isHttpError(thrown) && thrown.status).toBe(404);
  });

  it("goes back to the list with a notice when the export is refused", async () => {
    for (const status of [403, 429, 500]) {
      server.use(
        handle(op.exportSchemaSqlApiV1SchemaConnectionIdExportGet, () =>
          problem(status, { code: "REFUSED" } as never)
        )
      );
      const { thrown, cookies } = await run();
      expect(isRedirect(thrown) && thrown.location, String(status)).toBe(LIST);
      expect(cookies.set).toHaveBeenCalledWith("notice", "schema_export_failed", expect.anything());
    }
  });

  it("sends a signed-out person to log in, and hands a refused body back unread", async () => {
    let cancelled = false;
    exportStub.impl = () =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            cancel() {
              cancelled = true;
            },
          }),
          { status: 401 }
        )
      );
    try {
      const { thrown } = await run();
      expect(isRedirect(thrown) && thrown.location).toContain("/login");
      expect(cancelled).toBe(true);
    } finally {
      exportStub.impl = null;
    }
  });
});
