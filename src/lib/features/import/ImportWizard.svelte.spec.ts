import { describe, expect, it } from "vitest";
import { render } from "vitest-browser-svelte";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { IMPORT_SESSION_ID, importInitReadyResponse } from "#lib/testing/api/fixtures/import.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import ImportFixture from "./import.fixture.svelte";

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

describe("ImportWizard", () => {
  it("rejects legacy .xls files, parses CSV in worker, inits, and uploads chunk under 5 MiB", async () => {
    let uploadedChunks = 0;

    worker.use(
      sessionFresh(),
      handle(
        op.initChunkedImportApiV1TablesConnectionIdImportInitPost,
        () => importInitReadyResponse
      ),
      handle(op.processImportChunkApiV1TablesConnectionIdImportChunkPost, async ({ request }) => {
        const body = (await request.json()) as { rows: unknown[] };
        uploadedChunks++;
        return { status: "accepted" as const, chunk_index: 0, inserted: body.rows.length };
      }),
      handle(op.completeChunkedImportApiV1TablesConnectionIdImportCompletePost, () => ({
        status: "completed" as const,
        import_session_id: IMPORT_SESSION_ID,
        message: null,
      }))
    );

    const screen = await render(ImportFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      schemas: ["public"],
      initialSchema: "public",
      initialTable: "",
      initialTables: ["orders"],
      initialDetail: null,
      initialSchemaEpoch: 1,
      policy: null,
      role: "editor",
      guest: false,
      impersonating: false,
    });

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    const legacy = new File(["abc"], "legacy.xls", { type: "application/vnd.ms-excel" });
    const dt1 = new DataTransfer();
    dt1.items.add(legacy);
    input.files = dt1.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await expect.element(screen.getByTestId("import-file-error")).toHaveTextContent(".xlsx");

    const csv = new File(["id,name\n1,Ada\n2,Linus\n"], "users.csv", { type: "text/csv" });
    const dt2 = new DataTransfer();
    dt2.items.add(csv);
    input.files = dt2.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));

    await expect
      .element(screen.getByTestId("import-parsed-summary"))
      .toHaveTextContent("2 rows, 2 columns");
    await screen.getByTestId("import-init-btn").click();
    await expect.element(screen.getByTestId("import-schema-ready-alert")).toBeVisible();

    await screen.getByTestId("import-upload-btn").click();
    await expect.element(screen.getByTestId("import-complete-card")).toBeVisible();
    await expect.element(screen.getByTestId("import-post-index-section")).toBeVisible();
    expect(uploadedChunks).toBe(1);
  });

  it("retries once with halved chunk budget after a 413 chunk response", async () => {
    let attempts = 0;

    worker.use(
      sessionFresh(),
      handle(
        op.initChunkedImportApiV1TablesConnectionIdImportInitPost,
        () => importInitReadyResponse
      ),
      handle(op.processImportChunkApiV1TablesConnectionIdImportChunkPost, async ({ request }) => {
        attempts++;
        if (attempts === 1) {
          return new Response(
            JSON.stringify({ code: "PAYLOAD_TOO_LARGE", error: "Chunk exceeded 5 MiB." }),
            { status: 413, headers: { "content-type": "application/json" } }
          ) as never;
        }
        const body = (await request.json()) as { rows: unknown[] };
        return { status: "accepted" as const, chunk_index: 0, inserted: body.rows.length };
      }),
      handle(op.completeChunkedImportApiV1TablesConnectionIdImportCompletePost, () => ({
        status: "completed" as const,
        import_session_id: IMPORT_SESSION_ID,
        message: null,
      }))
    );

    const screen = await render(ImportFixture, {
      workspaceId: WS,
      connection: { ...readWriteConnection, id: CONNECTION_ID },
      schemas: ["public"],
      initialSchema: "public",
      initialTable: "",
      initialTables: ["orders"],
      initialDetail: null,
      initialSchemaEpoch: 1,
      policy: null,
      role: "editor",
      guest: false,
      impersonating: false,
    });

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    const csv = new File(["id,name\n1,Ada\n2,Linus\n"], "retry.csv", { type: "text/csv" });
    const dt = new DataTransfer();
    dt.items.add(csv);
    input.files = dt.files;
    input.dispatchEvent(new Event("change", { bubbles: true }));

    await expect
      .element(screen.getByTestId("import-parsed-summary"))
      .toHaveTextContent("2 rows, 2 columns");
    await screen.getByTestId("import-init-btn").click();
    await expect.element(screen.getByTestId("import-schema-ready-alert")).toBeVisible();

    await screen.getByTestId("import-upload-btn").click();
    await expect.element(screen.getByTestId("import-complete-card")).toBeVisible();
    expect(attempts).toBe(2);
  });
});
