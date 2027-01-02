import { describe, expect, it } from "vitest";
import {
  classifyImportFailure,
  completeChunkedImport,
  createApiClient,
  importAddMissingColumns,
  importAddPostImportIndexes,
  importCreateTable,
  initChunkedImport,
  sendImportChunk,
  toApiError,
  type ImportFailure,
  type TableErrorCode,
} from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  IMPORT_SESSION_ID,
  importChunkAcceptedResponse,
  importCompleteResponse,
  importInitReadyResponse,
  importSchemaDryRunResponse,
} from "#lib/testing/api/fixtures/import.ts";
import { handle, op } from "#lib/testing/api/handlers.ts";
import { server } from "#lib/testing/api/server.ts";

const client = createApiClient({ baseUrl: "http://api.test" });

const answer = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  toApiError(body, new Response(null, { status, headers }));

const envelope = (code: string, detail: Record<string, unknown> = {}) => ({
  error: detail.message ?? code,
  code,
  detail: { code, message: detail.message ?? code, ...detail },
  request_id: "req-imp-1",
});

const ALL_TABLE_CODES = [
  "WORKSPACE_REQUIRED",
  "TABLE_REQUEST_INVALID",
  "QUERY_FAILED",
  "INSERT_FAILED",
  "UPDATE_FAILED",
  "DELETE_FAILED",
  "BULK_UPDATE_FAILED",
  "BULK_DELETE_FAILED",
  "IMPORT_VALUE_INVALID",
  "IMPORT_ROW_LIMIT_REACHED",
  "IMPORT_CONCURRENCY_LIMIT_REACHED",
  "ROW_LOCK_LIMIT_REACHED",
  "CONNECTION_NOT_FOUND",
  "ROW_NOT_FOUND",
  "IMPORT_SESSION_EXPIRED",
  "IMPORT_FOREIGN_KEY_VIOLATION",
  "IMPORT_SCHEMA_NOT_READY",
  "IMPORT_INSERT_FAILED",
  "DATABASE_UNAVAILABLE",
  "IMPORT_UNAVAILABLE",
  "HTTP_ERROR",
] as const satisfies readonly TableErrorCode[];

type Exhaustive<Listed, Declared> = [Exclude<Declared, Listed>] extends [never] ? true : never;
const exhaustive: Exhaustive<(typeof ALL_TABLE_CODES)[number], TableErrorCode> = true;
void exhaustive;

describe("import API wrappers", () => {
  it("calls init, chunk, complete, and all three import schema shortcut endpoints", async () => {
    server.use(
      handle(
        op.initChunkedImportApiV1TablesConnectionIdImportInitPost,
        () => importInitReadyResponse
      ),
      handle(
        op.processImportChunkApiV1TablesConnectionIdImportChunkPost,
        () => importChunkAcceptedResponse
      ),
      handle(op.completeChunkedImportApiV1TablesConnectionIdImportCompletePost, ({ request }) => {
        expect(new URL(request.url).searchParams.get("import_session_id")).toBe(IMPORT_SESSION_ID);
        return importCompleteResponse;
      }),
      handle(
        op.importCreateNewTableApiV1TablesConnectionIdImportSchemaCreateTablePost,
        () => importSchemaDryRunResponse
      ),
      handle(
        op.importAddMissingColumnsApiV1TablesConnectionIdImportSchemaAddMissingColumnsPost,
        () => importSchemaDryRunResponse
      ),
      handle(
        op.importAddPostImportIndexesApiV1TablesConnectionIdImportSchemaAddPostImportIndexesPost,
        () => importSchemaDryRunResponse
      )
    );

    const init = await initChunkedImport(client, CONNECTION_ID, {
      schema_name: "public",
      table_name: "imported_orders",
      columns: ["id", "email"],
      total_expected_rows: 250,
    });
    expect(init.status).toBe("ready_for_chunks");
    expect(init.import_session_id).toBe(IMPORT_SESSION_ID);

    const chunk = await sendImportChunk(client, CONNECTION_ID, {
      import_session_id: IMPORT_SESSION_ID,
      chunk_index: 0,
      rows: [{ id: 1, email: "a@example.test" }],
    });
    expect(chunk.inserted).toBe(250);

    const completed = await completeChunkedImport(client, CONNECTION_ID, IMPORT_SESSION_ID);
    expect(completed.status).toBe("completed");

    const createDry = await importCreateTable(client, CONNECTION_ID, {
      schema_name: "public",
      table_name: "imported_orders",
      columns: [{ name: "id", data_type: "integer" }],
      dry_run: true,
    });
    expect(createDry).toHaveProperty("dry_run", true);

    const addCols = await importAddMissingColumns(client, CONNECTION_ID, {
      schema_name: "public",
      table_name: "imported_orders",
      columns: [{ name: "email", data_type: "text" }],
      dry_run: true,
    });
    expect(addCols).toHaveProperty("dry_run", true);

    const addIdx = await importAddPostImportIndexes(client, CONNECTION_ID, {
      schema_name: "public",
      table_name: "imported_orders",
      indexes: [{ name: "idx_orders_email", columns: ["email"] }],
      dry_run: true,
    });
    expect(addIdx).toHaveProperty("dry_run", true);
  });

  it("requires path parameters on import wrappers", () => {
    const check = () => {
      // @ts-expect-error connectionId and body required
      void initChunkedImport(client);
      // @ts-expect-error importSessionId required
      void completeChunkedImport(client, CONNECTION_ID);
    };
    expect(typeof check).toBe("function");
  });
});

describe("classifyImportFailure", () => {
  it.each(ALL_TABLE_CODES)("maps declared TableErrorCode %s without falling to other", (code) => {
    const failure = classifyImportFailure(answer(409, envelope(code)));
    expect(failure.kind).not.toBe("other");
    expect(failure.code).toBe(code);
  });

  it("extracts IMPORT_SCHEMA_NOT_READY details, raw 413 body, 402 quota, 404 expiry, 429, and network error", () => {
    expect(
      classifyImportFailure(
        answer(
          409,
          envelope("IMPORT_SCHEMA_NOT_READY", {
            message: "Missing columns on target table",
            missing_columns: ["phone", "notes"],
            required_schema_changes: [{ kind: "add_missing_columns" }],
          })
        )
      )
    ).toEqual<ImportFailure>({
      kind: "schema_not_ready",
      code: "IMPORT_SCHEMA_NOT_READY",
      message: "Missing columns on target table",
      missingColumns: ["phone", "notes"],
      requiredSchemaChanges: [{ kind: "add_missing_columns" }],
    });

    expect(
      classifyImportFailure(
        answer(413, { detail: "Payload Too Large. Ingress connection severed." })
      )
    ).toEqual({
      kind: "too_large",
      code: "unknown",
      message: "Payload Too Large. Ingress connection severed.",
    });

    expect(
      classifyImportFailure(
        answer(402, envelope("IMPORT_ROW_LIMIT_REACHED", { message: "Hourly cap" }))
      )
    ).toEqual({
      kind: "quota_exceeded",
      code: "IMPORT_ROW_LIMIT_REACHED",
      message: "Hourly cap",
    });

    expect(
      classifyImportFailure(answer(404, envelope("IMPORT_SESSION_EXPIRED", { message: "Expired" })))
    ).toEqual({
      kind: "session_expired",
      code: "IMPORT_SESSION_EXPIRED",
      message: "Expired",
    });

    expect(
      classifyImportFailure(
        answer(404, envelope("CONNECTION_NOT_FOUND", { message: "Connection missing" }))
      )
    ).toEqual({
      kind: "table_error",
      code: "CONNECTION_NOT_FOUND",
      message: "Connection missing",
      status: 404,
    });

    expect(
      classifyImportFailure(
        answer(
          429,
          envelope("IMPORT_CONCURRENCY_LIMIT_REACHED", { message: "Another import running" }),
          { "retry-after": "30" }
        )
      )
    ).toEqual({
      kind: "concurrency_limit",
      code: "IMPORT_CONCURRENCY_LIMIT_REACHED",
      message: "Another import running",
      retryAfter: 30,
    });

    expect(
      classifyImportFailure(
        answer(
          409,
          envelope("IMPORT_FOREIGN_KEY_VIOLATION", { constraint: "fk_user", column: "user_id" })
        )
      )
    ).toMatchObject({ kind: "foreign_key", constraint: "fk_user", column: "user_id" });

    expect(classifyImportFailure(toApiError(null))).toEqual({
      kind: "network_uncertain",
      code: "network_error",
      message: "network_error",
    });

    expect(
      classifyImportFailure(
        answer(500, envelope("IMPORT_INSERT_FAILED", { message: "Rolled back" }))
      )
    ).toEqual({
      kind: "server_error",
      code: "IMPORT_INSERT_FAILED",
      message: "Rolled back",
      status: 500,
    });
  });
});
