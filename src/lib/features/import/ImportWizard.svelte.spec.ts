import { describe, expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-svelte";
import { readWriteConnection } from "#lib/testing/api/fixtures/connections.ts";
import { IMPORT_SESSION_ID, importInitReadyResponse } from "#lib/testing/api/fixtures/import.ts";
import { CONNECTION_ID } from "#lib/testing/api/fixtures/tables.ts";
import { handle, op, problem, sessionFresh } from "#lib/testing/api/handlers.ts";
import { worker } from "#lib/testing/api/worker.ts";
import ImportFixture from "./import.fixture.svelte";

const WS = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

function baseProps() {
  return {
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
  };
}

function selectFile(input: HTMLInputElement, file: File) {
  const dt = new DataTransfer();
  dt.items.add(file);
  input.files = dt.files;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}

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

    const screen = await render(ImportFixture, baseProps());

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    selectFile(input, new File(["abc"], "legacy.xls", { type: "application/vnd.ms-excel" }));
    await expect.element(screen.getByTestId("import-file-error")).toHaveTextContent(".xlsx");

    selectFile(input, new File(["id,name\n1,Ada\n2,Linus\n"], "users.csv", { type: "text/csv" }));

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

  it("retries once with halved chunk budget after a 413 chunk response without duplicating chunk 0 rows", async () => {
    const sentRows: Array<Array<{ id: string; name: string }>> = [];
    let returned413 = false;

    worker.use(
      sessionFresh(),
      handle(op.initChunkedImportApiV1TablesConnectionIdImportInitPost, () => ({
        ...importInitReadyResponse,
        chunk_size_limit: 1,
      })),
      handle(op.processImportChunkApiV1TablesConnectionIdImportChunkPost, async ({ request }) => {
        const body = (await request.json()) as {
          chunk_index: number;
          rows: Array<{ id: string; name: string }>;
        };
        sentRows.push(body.rows);
        if (sentRows.length === 2 && !returned413) {
          returned413 = true;
          return new Response(
            JSON.stringify({ code: "PAYLOAD_TOO_LARGE", error: "Chunk exceeded 5 MiB." }),
            { status: 413, headers: { "content-type": "application/json" } }
          );
        }
        return {
          status: "accepted" as const,
          chunk_index: body.chunk_index,
          inserted: body.rows.length,
        };
      }),
      handle(op.completeChunkedImportApiV1TablesConnectionIdImportCompletePost, () => ({
        status: "completed" as const,
        import_session_id: IMPORT_SESSION_ID,
        message: null,
      }))
    );

    const screen = await render(ImportFixture, baseProps());

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    selectFile(input, new File(["id,name\n1,Ada\n2,Linus\n"], "retry.csv", { type: "text/csv" }));

    await expect
      .element(screen.getByTestId("import-parsed-summary"))
      .toHaveTextContent("2 rows, 2 columns");
    await screen.getByTestId("import-init-btn").click();
    await expect.element(screen.getByTestId("import-schema-ready-alert")).toBeVisible();

    await screen.getByTestId("import-upload-btn").click();
    await expect.element(screen.getByTestId("import-complete-card")).toBeVisible();
    // Attempt 1: Ada (accepted). Attempt 2: Linus (413). Attempt 3: Linus only (accepted).
    expect(sentRows).toHaveLength(3);
    expect(sentRows[0]!.map((r) => r.name)).toEqual(["Ada"]);
    expect(sentRows[1]!.map((r) => r.name)).toEqual(["Linus"]);
    expect(sentRows[2]!.map((r) => r.name)).toEqual(["Linus"]);
  });

  it("disables resume button on network_uncertain so non-idempotent chunks are not resent", async () => {
    let released = false;
    worker.use(
      sessionFresh(),
      handle(
        op.initChunkedImportApiV1TablesConnectionIdImportInitPost,
        () => importInitReadyResponse
      ),
      handle(op.processImportChunkApiV1TablesConnectionIdImportChunkPost, () => Response.error()),
      handle(op.completeChunkedImportApiV1TablesConnectionIdImportCompletePost, () => {
        released = true;
        return {
          status: "completed" as const,
          import_session_id: IMPORT_SESSION_ID,
          message: null,
        };
      })
    );

    const screen = await render(ImportFixture, baseProps());

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    selectFile(input, new File(["id,name\n1,Ada\n"], "net.csv", { type: "text/csv" }));

    await expect
      .element(screen.getByTestId("import-parsed-summary"))
      .toHaveTextContent("1 rows, 2 columns");
    await screen.getByTestId("import-init-btn").click();
    await expect.element(screen.getByTestId("import-schema-ready-alert")).toBeVisible();

    await screen.getByTestId("import-upload-btn").click();
    await expect.element(screen.getByTestId("import-upload-error")).toBeVisible();
    await expect.element(screen.getByTestId("import-upload-btn")).toBeDisabled();
    await expect.element(screen.getByTestId("import-cancel-btn")).toBeEnabled();
    await screen.getByTestId("import-cancel-btn").click();
    await expect.poll(() => released).toBe(true);
  });

  it("re-parses CSV when toggling the hasHeader checkbox", async () => {
    const screen = await render(ImportFixture, baseProps());

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    selectFile(input, new File(["id,name\n1,Ada\n2,Linus\n"], "hdr.csv", { type: "text/csv" }));

    await expect
      .element(screen.getByTestId("import-parsed-summary"))
      .toHaveTextContent("2 rows, 2 columns");

    await screen.getByTestId("import-has-header-checkbox").click();
    await expect
      .element(screen.getByTestId("import-parsed-summary"))
      .toHaveTextContent("3 rows, 2 columns");
  });

  it("displays uploadFailure when importSessionId is null on init error and after 404 session_expired", async () => {
    let initAttempt = 0;

    worker.use(
      sessionFresh(),
      handle(op.initChunkedImportApiV1TablesConnectionIdImportInitPost, () => {
        initAttempt++;
        if (initAttempt === 1) {
          return problem(500, { code: "IMPORT_UNAVAILABLE", detail: "Import service offline." });
        }
        return importInitReadyResponse;
      }),
      handle(op.processImportChunkApiV1TablesConnectionIdImportChunkPost, () =>
        problem(404, { code: "IMPORT_SESSION_EXPIRED", detail: "Import session expired." })
      ),
      handle(op.completeChunkedImportApiV1TablesConnectionIdImportCompletePost, () => ({
        status: "completed" as const,
        import_session_id: IMPORT_SESSION_ID,
        message: null,
      }))
    );

    const screen = await render(ImportFixture, baseProps());

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    selectFile(input, new File(["id,name\n1,Ada\n"], "err.csv", { type: "text/csv" }));

    await expect
      .element(screen.getByTestId("import-parsed-summary"))
      .toHaveTextContent("1 rows, 2 columns");

    // Init error leaves importSessionId null but still renders the error alert.
    await screen.getByTestId("import-init-btn").click();
    await expect
      .element(screen.getByTestId("import-upload-error"))
      .toHaveTextContent("Import service offline.");

    // 404 session_expired clears importSessionId while keeping uploadFailure visible.
    await screen.getByTestId("import-init-btn").click();
    await expect.element(screen.getByTestId("import-schema-ready-alert")).toBeVisible();
    await screen.getByTestId("import-upload-btn").click();
    await expect
      .element(screen.getByTestId("import-upload-error"))
      .toHaveTextContent("Import session expired.");
    await expect.element(screen.getByTestId("import-upload-btn")).not.toBeInTheDocument();
  });

  it("shows empty state message and disables init for a CSV with no data rows", async () => {
    const screen = await render(ImportFixture, baseProps());

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    selectFile(input, new File(["id,name\n"], "empty.csv", { type: "text/csv" }));

    await expect
      .element(screen.getByTestId("import-empty-alert"))
      .toHaveTextContent("no data rows");
    await expect.element(screen.getByTestId("import-init-btn")).toBeDisabled();
  });

  it("does not reuse initialSchemaEpoch after switching targetSchema", async () => {
    let capturedEpoch: number | undefined;
    let analyticsEpochLoaded = false;

    worker.use(
      sessionFresh(),
      handle(op.listTablesApiV1TablesConnectionIdGet, () => ({ tables: [] })),
      handle(op.getSchemaEpochsApiV1SchemaConnectionIdSchemaEpochsGet, ({ request }) => {
        const schemaName = new URL(request.url).searchParams.get("schema_name") ?? "public";
        if (schemaName === "analytics") {
          analyticsEpochLoaded = true;
          return {
            schema_epoch: 42,
            schema_name: "analytics",
            object_schema_epochs: [],
          };
        }
        return {
          schema_epoch: 7,
          schema_name: schemaName,
          object_schema_epochs: [],
        };
      }),
      handle(op.initChunkedImportApiV1TablesConnectionIdImportInitPost, async ({ request }) => {
        const body = (await request.json()) as { base_schema_epoch?: number };
        capturedEpoch = body.base_schema_epoch;
        return importInitReadyResponse;
      }),
      handle(op.completeChunkedImportApiV1TablesConnectionIdImportCompletePost, () => ({
        status: "completed" as const,
        import_session_id: IMPORT_SESSION_ID,
        message: null,
      }))
    );

    const screen = await render(ImportFixture, {
      ...baseProps(),
      schemas: ["public", "analytics"],
      initialSchemaEpoch: 7,
    });

    const input = screen.getByTestId("import-file-input").element() as HTMLInputElement;
    selectFile(input, new File(["id,name\n1,Ada\n"], "events.csv", { type: "text/csv" }));

    await expect
      .element(screen.getByTestId("import-parsed-summary"))
      .toHaveTextContent("1 rows, 2 columns");

    await screen.getByTestId("import-schema-select").click();
    await page.getByRole("option", { name: "analytics", exact: true }).click();
    await expect.poll(() => analyticsEpochLoaded).toBe(true);

    await screen.getByTestId("import-init-btn").click();
    await expect.element(screen.getByTestId("import-schema-ready-alert")).toBeVisible();
    expect(capturedEpoch).toBe(42);
  });
});
