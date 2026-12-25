import { http, HttpResponse } from "msw";
import type { QueryHistoryItem, SavedQueryItem, SaveQueryRequest } from "#lib/api/index.ts";
import {
  appliedMigrationResult,
  cancelResponseOk,
  committedBatchResponse,
  describeResponse,
  explainAnalyzedResponse,
  explainPlainResponse,
  invalidRollbackRefusal,
  queryHistoryResponse,
  queryStreamEvents,
  rlsErrorResponse,
  rolledBackBatchResponse,
  savedQueriesListResponse,
  selectRowsResponse,
  streamReadOnlyRefusal,
  timeoutErrorResponse,
  truncatedRowsResponse,
} from "#lib/testing/api/fixtures/query.ts";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";

let history: QueryHistoryItem[] = [...queryHistoryResponse.history];
let saved: SavedQueryItem[] = [...savedQueriesListResponse.saved];
let seq = 10;
let expireNextConfirm = false;
let executeBodies: Array<{ sql: string; confirm_token?: string | null }> = [];

export function resetQueryMock(): void {
  history = [...queryHistoryResponse.history];
  saved = [...savedQueriesListResponse.saved];
  seq = 10;
  expireNextConfirm = false;
  executeBodies = [];
}

export const queryHandlers = [
  http.get("*/__mock/query", () => HttpResponse.json({ executeBodies })),

  http.post("*/__mock/query", async ({ request }) => {
    const patch = (await request.json()) as { expireNextConfirm?: boolean };
    if (typeof patch.expireNextConfirm === "boolean") {
      expireNextConfirm = patch.expireNextConfirm;
    }
    return new HttpResponse(null, { status: 204 });
  }),

  http.post("*/api/v1/query/:connectionId/execute", async ({ request, params }) => {
    const body = (await request.json()) as {
      sql: string;
      confirm_token?: string | null;
      down_sql?: string | null;
    };
    executeBodies.push({ sql: body.sql, confirm_token: body.confirm_token ?? null });
    const sql = body.sql.trim();
    const upper = sql.toUpperCase();

    if (body.down_sql && upper.includes("BAD_DOWN")) {
      return HttpResponse.json(invalidRollbackRefusal, { status: 400 });
    }
    if (upper.includes("UNAVAILABLE")) {
      return HttpResponse.json(
        { code: "CONFIRMATION_UNAVAILABLE", error: "Confirmation service paused." },
        { status: 503 }
      );
    }
    if (upper.includes("LOCK_CONTENTION")) {
      return HttpResponse.json(
        {
          code: "APPLY_LOCK_CONTENTION",
          error: "Another migration holds the lock.",
          detail: { migration_id: "mig-0004" },
        },
        { status: 409 }
      );
    }
    if (upper.startsWith("DELETE") && !body.confirm_token) {
      return HttpResponse.json(
        {
          code: "CONFIRMATION_REQUIRED",
          error: "Confirm destructive DELETE statement.",
          detail: {
            code: "CONFIRMATION_REQUIRED",
            message: "Confirm destructive DELETE statement.",
            confirm_token: "e2e-del-token",
            expires_in_seconds: 300,
            governed_by: "query",
            statement_class: "write",
            risk_level: "destructive",
            risk_reasons: ["Unfiltered DELETE statement"],
          },
        },
        { status: 409 }
      );
    }
    if (upper.startsWith("INSERT") && !body.confirm_token) {
      return HttpResponse.json(
        {
          code: "CONFIRMATION_REQUIRED",
          error: "Confirm INSERT statement.",
          detail: {
            code: "CONFIRMATION_REQUIRED",
            message: "Confirm INSERT statement.",
            confirm_token: "e2e-ins-token",
            expires_in_seconds: 300,
            governed_by: "query",
            statement_class: "write",
            risk_level: "risky",
            risk_reasons: ["Writes rows"],
          },
        },
        { status: 409 }
      );
    }
    if (body.confirm_token === "expired-token" || (body.confirm_token && expireNextConfirm)) {
      expireNextConfirm = false;
      return HttpResponse.json(
        {
          code: "CONFIRMATION_INVALID",
          error: "Confirmation expired.",
          detail: {
            code: "CONFIRMATION_INVALID",
            message: "Earlier confirmation expired.",
            confirm_token: "e2e-fresh-token",
            expires_in_seconds: 300,
            governed_by: "query",
            statement_class: "write",
            risk_level: "destructive",
            risk_reasons: ["Fresh token issued"],
          },
        },
        { status: 409 }
      );
    }

    history = [
      {
        id: `hist-${seq++}`,
        workspace_id: String(params.connectionId),
        sql,
        duration_ms: 14,
        row_count: 2,
        error: null,
        executed_at: new Date().toISOString(),
      },
      ...history,
    ];

    if (upper.includes("RLS_FAIL")) return HttpResponse.json(rlsErrorResponse);
    if (upper.includes("TIMEOUT_FAIL")) return HttpResponse.json(timeoutErrorResponse);
    if (upper.includes("BATCH_OK")) return HttpResponse.json(committedBatchResponse);
    if (upper.includes("BATCH_ROLLBACK")) return HttpResponse.json(rolledBackBatchResponse);
    if (upper.includes("TRUNCATED")) return HttpResponse.json(truncatedRowsResponse);
    if (upper.startsWith("ALTER TABLE")) {
      return HttpResponse.json({
        ...selectRowsResponse,
        columns: [],
        rows: [],
        row_count: 0,
        migration: appliedMigrationResult,
      });
    }
    return HttpResponse.json(selectRowsResponse);
  }),

  http.post("*/api/v1/query/:connectionId/stream", async ({ request }) => {
    const body = (await request.json()) as { sql: string };
    const upper = body.sql.toUpperCase();
    if (upper.startsWith("DELETE") || upper.startsWith("INSERT")) {
      return HttpResponse.json(streamReadOnlyRefusal, { status: 400 });
    }
    if (upper.includes("RATE_LIMIT")) {
      return HttpResponse.json(
        { code: "RATE_LIMITED", error: "Rate limited" },
        { status: 429, headers: { "retry-after": "3" } }
      );
    }
    return sseResponse(queryStreamEvents);
  }),

  http.post("*/api/v1/query/:connectionId/cancel", () => HttpResponse.json(cancelResponseOk)),

  http.post("*/api/v1/query/:connectionId/explain", async ({ request }) => {
    const body = (await request.json()) as {
      sql: string;
      analyze?: boolean;
      confirm_token?: string;
    };
    if (body.sql.toUpperCase().startsWith("ALTER TABLE")) {
      return HttpResponse.json(
        {
          code: "SCHEMA_CHANGE_NOT_EXPLAINABLE",
          error: "Schema changes cannot be explained.",
          detail: {
            code: "SCHEMA_CHANGE_NOT_EXPLAINABLE",
            message: "Schema changes cannot be explained.",
          },
        },
        { status: 400 }
      );
    }
    if (body.analyze && !body.confirm_token) {
      return HttpResponse.json(
        {
          code: "CONFIRMATION_REQUIRED",
          error: "Confirm EXPLAIN ANALYZE.",
          detail: {
            code: "CONFIRMATION_REQUIRED",
            message: "EXPLAIN ANALYZE executes the query.",
            confirm_token: "e2e-explain-token",
            expires_in_seconds: 300,
            governed_by: "query",
            statement_class: "write",
            risk_level: "risky",
            risk_reasons: ["Executes statement"],
          },
        },
        { status: 409 }
      );
    }
    return HttpResponse.json(body.analyze ? explainAnalyzedResponse : explainPlainResponse);
  }),

  http.post("*/api/v1/query/:connectionId/describe", async ({ request }) => {
    const body = (await request.json()) as { sql: string };
    if (body.sql.toUpperCase().includes("DESCRIBE_ERROR")) {
      return HttpResponse.json({ columns: [], error: "Cannot describe query" });
    }
    return HttpResponse.json(describeResponse);
  }),

  http.get("*/api/v1/query/:connectionId/history", ({ request }) => {
    const url = new URL(request.url);
    const limit = Number(url.searchParams.get("limit") ?? 50);
    const offset = Number(url.searchParams.get("offset") ?? 0);
    return HttpResponse.json({ history: history.slice(offset, offset + limit) });
  }),

  http.delete("*/api/v1/query/:connectionId/history", () => {
    history = [];
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("*/api/v1/query/:connectionId/saved", () => HttpResponse.json({ saved })),

  http.post("*/api/v1/query/:connectionId/saved", async ({ request, params }) => {
    const body = (await request.json()) as SaveQueryRequest;
    const item: SavedQueryItem = {
      id: `sq-${seq++}`,
      workspace_id: String(params.connectionId),
      name: body.name,
      description: body.description ?? null,
      sql: body.sql,
      tags: body.tags ?? [],
      is_public: Boolean(body.is_public),
      is_owner: true,
      created_at: new Date().toISOString(),
    };
    saved = [item, ...saved];
    return HttpResponse.json(
      { id: item.id, workspace_id: item.workspace_id, name: item.name },
      { status: 201 }
    );
  }),

  http.delete("*/api/v1/query/:connectionId/saved/:queryId", ({ params }) => {
    const idx = saved.findIndex((q) => q.id === params.queryId);
    if (idx === -1) {
      return HttpResponse.json(
        { code: "SAVED_QUERY_NOT_FOUND", error: "Saved query not found" },
        { status: 404 }
      );
    }
    saved = saved.filter((q) => q.id !== params.queryId);
    return new HttpResponse(null, { status: 204 });
  }),
];
