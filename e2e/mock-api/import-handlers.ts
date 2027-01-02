import { http, HttpResponse, type HttpHandler } from "msw";
import type { ImportChunkRequest, ImportInitRequest, WorkspaceRole } from "#lib/api/index.ts";
import { ROLE_RANK } from "#lib/domain/access/actions.ts";
import { handle, op, type ResolverInfo } from "#lib/testing/api/handlers.ts";
import {
  IMPORT_SESSION_ID,
  importInitReadyResponse,
  importInitSchemaRequiredResponse,
  importSchemaDryRunResponse,
} from "#lib/testing/api/fixtures/import.ts";
import { state } from "./state.ts";

interface Helpers {
  claimsOf(request: { headers: Headers }): { sub?: string; workspace_id?: string | null } | null;
  unauthorized(): Response;
}

const coded = (status: number, code: string, message = code, detail: unknown = { code, message }) =>
  HttpResponse.json({ code, error: message, detail, request_id: "mock" } as never, { status });

interface ImportMockState {
  schemaRequiredUntilCreated: boolean;
  failChunkWith: "too_large" | "quota" | "foreign_key" | "rate_limited" | null;
  receivedChunks: ImportChunkRequest[];
  insertedTotal: number;
  createdTable: boolean;
}

let mockState: ImportMockState = {
  schemaRequiredUntilCreated: false,
  failChunkWith: null,
  receivedChunks: [],
  insertedTotal: 0,
  createdTable: false,
};

export function resetImportMock(): void {
  mockState = {
    schemaRequiredUntilCreated: false,
    failChunkWith: null,
    receivedChunks: [],
    insertedTotal: 0,
    createdTable: false,
  };
}

export function importHandlers({ claimsOf, unauthorized }: Helpers): HttpHandler[] {
  function requireConnection(info: ResolverInfo, minRole: WorkspaceRole) {
    const claims = claimsOf(info.request);
    if (!claims?.sub || !claims.workspace_id) return unauthorized();
    const ws = state.workspaces.get(claims.workspace_id);
    if (!ws || ROLE_RANK[ws.role] < ROLE_RANK[minRole]) {
      return coded(403, "INSUFFICIENT_ROLE", `${minRole} role required`);
    }
    const connectionId = String(info.params.connection_id ?? "");
    const conn = state.connections.find(
      (c) => c.id === connectionId && c.workspace_id === claims.workspace_id
    );
    if (!conn) return coded(404, "CONNECTION_NOT_FOUND", "Connection not found.");
    return { workspaceId: claims.workspace_id, connectionId };
  }

  return [
    http.get("*/__mock/import", () => HttpResponse.json(mockState)),

    http.post("*/__mock/import", async ({ request }) => {
      const patch = (await request.json()) as Partial<ImportMockState>;
      mockState = { ...mockState, ...patch };
      return new HttpResponse(null, { status: 204 });
    }),

    handle(op.initChunkedImportApiV1TablesConnectionIdImportInitPost, async (info) => {
      const ctx = requireConnection(info, "editor");
      if (ctx instanceof Response) return ctx as never;
      const body = (await info.request.json()) as ImportInitRequest;
      if (mockState.schemaRequiredUntilCreated && !mockState.createdTable) {
        return {
          ...structuredClone(importInitSchemaRequiredResponse),
          message: `Table ${body.schema_name ?? "public"}.${body.table_name} does not exist yet.`,
        } as never;
      }
      return {
        ...structuredClone(importInitReadyResponse),
        import_session_id: IMPORT_SESSION_ID,
      } as never;
    }),

    handle(op.processImportChunkApiV1TablesConnectionIdImportChunkPost, async (info) => {
      const ctx = requireConnection(info, "editor");
      if (ctx instanceof Response) return ctx as never;
      const body = (await info.request.json()) as ImportChunkRequest;

      if (mockState.failChunkWith === "too_large") {
        mockState.failChunkWith = null;
        return HttpResponse.json(
          { error: "Payload exceeds 5 MiB ingress cap", max_bytes: 5_242_880 } as never,
          { status: 413 }
        );
      }
      if (mockState.failChunkWith === "quota") {
        mockState.failChunkWith = null;
        return coded(402, "PLAN_QUOTA_EXCEEDED", "Row quota exceeded.") as never;
      }
      if (mockState.failChunkWith === "foreign_key") {
        mockState.failChunkWith = null;
        return coded(422, "IMPORT_FOREIGN_KEY_VIOLATION", "Missing referenced row.", {
          code: "IMPORT_FOREIGN_KEY_VIOLATION",
          constraint: "orders_customer_id_fkey",
          column: "customer_id",
          table: "public.customers",
        }) as never;
      }
      if (mockState.failChunkWith === "rate_limited") {
        mockState.failChunkWith = null;
        return new Response(
          JSON.stringify({ code: "IMPORT_CONCURRENCY_LIMIT_REACHED", error: "Slow down" }),
          {
            status: 429,
            headers: { "content-type": "application/json", "retry-after": "2" },
          }
        ) as never;
      }

      mockState.receivedChunks.push(body);
      mockState.insertedTotal += body.rows.length;
      return HttpResponse.json(
        {
          status: "accepted",
          chunk_index: body.chunk_index,
          inserted: body.rows.length,
        } as never,
        { status: 202 }
      );
    }),

    handle(op.completeChunkedImportApiV1TablesConnectionIdImportCompletePost, (info) => {
      const ctx = requireConnection(info, "editor");
      if (ctx instanceof Response) return ctx as never;
      return {
        status: "completed",
        import_session_id: IMPORT_SESSION_ID,
        message: `Imported ${mockState.insertedTotal} rows.`,
      } as never;
    }),

    handle(
      op.importCreateNewTableApiV1TablesConnectionIdImportSchemaCreateTablePost,
      async (info) => {
        const ctx = requireConnection(info, "editor");
        if (ctx instanceof Response) return ctx as never;
        const body = (await info.request.json()) as { dry_run?: boolean };
        if (body.dry_run) return structuredClone(importSchemaDryRunResponse) as never;
        mockState.createdTable = true;
        return {
          dry_run: false,
          status: "applied",
          sql: ["CREATE TABLE public.imported_orders (id integer);"],
          migration_id: null,
          schema_epoch: 8,
        } as never;
      }
    ),

    handle(
      op.importAddMissingColumnsApiV1TablesConnectionIdImportSchemaAddMissingColumnsPost,
      async (info) => {
        const ctx = requireConnection(info, "editor");
        if (ctx instanceof Response) return ctx as never;
        const body = (await info.request.json()) as { dry_run?: boolean };
        if (body.dry_run) return structuredClone(importSchemaDryRunResponse) as never;
        mockState.createdTable = true;
        return {
          dry_run: false,
          status: "applied",
          sql: ["ALTER TABLE public.orders ADD COLUMN notes text;"],
          migration_id: null,
          schema_epoch: 8,
        } as never;
      }
    ),

    handle(
      op.importAddPostImportIndexesApiV1TablesConnectionIdImportSchemaAddPostImportIndexesPost,
      async (info) => {
        const ctx = requireConnection(info, "editor");
        if (ctx instanceof Response) return ctx as never;
        const body = (await info.request.json()) as { dry_run?: boolean };
        if (body.dry_run) return structuredClone(importSchemaDryRunResponse) as never;
        return {
          dry_run: false,
          status: "applied",
          sql: ["CREATE INDEX idx_imported ON public.imported_orders (id);"],
          migration_id: null,
          schema_epoch: 8,
        } as never;
      }
    ),
  ];
}
