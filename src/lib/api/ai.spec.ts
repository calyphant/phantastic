import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import {
  createApiClient,
  createChatSession,
  deleteChatSession,
  getAiQuota,
  getAiStatus,
  getChatSession,
  listConnectionChatSessions,
  listWorkspaceChatSessions,
  optimizeAiQuery,
  registerAiSchemaChange,
  registerAiSqlMigration,
  runAiTask,
  streamAiExplain,
  streamAiSql,
  streamAiTask,
  streamChatTurn,
} from "#lib/api/index.ts";
import {
  CONNECTION_ID,
  aiChatSession,
  aiChatSessionList,
  aiContextTaskResponse,
  aiOptimizeResponse,
  aiQuotaHealthy,
  aiSchemaChangePreview,
  aiSqlMigrationResponse,
  aiStatusAvailable,
} from "#lib/testing/api/fixtures/ai.ts";
import { appliedMigrationResult } from "#lib/testing/api/fixtures/query.ts";
import { server } from "#lib/testing/api/server.ts";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";

const client = createApiClient({ baseUrl: "http://api.test" });
const base = "http://api.test/api/v1/ai";
const READ_ONLY_SAFETY = {
  mode: "read_only_assistant",
  allow_execution: false,
  allow_destructive_sql: false,
} as const;

describe("AI API wrappers", () => {
  it("reads status (with chat_enabled) and quota", async () => {
    server.use(
      http.get(`${base}/status`, () => HttpResponse.json(aiStatusAvailable)),
      http.get(`${base}/quota`, () => HttpResponse.json(aiQuotaHealthy))
    );
    const status = await getAiStatus(client);
    expect(status.chat_enabled).toBe(true);
    expect((await getAiQuota(client)).remaining).toBe(88);
  });

  it("leaves all four SSE stream bodies unread and sends read-only safety intact", async () => {
    let seenSafety: unknown = null;
    server.use(
      http.post(`${base}/${CONNECTION_ID}/sql`, () =>
        sseResponse([{ type: "chunk", text: "SELECT 1" }, { type: "done" }])
      ),
      http.post(`${base}/${CONNECTION_ID}/explain`, () =>
        sseResponse([{ type: "chunk", text: "Reads table" }, { type: "done" }])
      ),
      http.post(`${base}/${CONNECTION_ID}/task/stream`, async ({ request }) => {
        const body = (await request.json()) as { safety: unknown };
        seenSafety = body.safety;
        return sseResponse([{ type: "chunk", text: "Analysis" }, { type: "done" }]);
      }),
      http.post(`${base}/chat/sessions/chat-1/turn`, () =>
        sseResponse([{ type: "chunk", text: "Reply" }, { type: "done" }])
      )
    );

    const r1 = await streamAiSql(client, CONNECTION_ID, { natural_language: "list users" });
    const r2 = await streamAiExplain(client, CONNECTION_ID, { sql: "SELECT 1" });
    const r3 = await streamAiTask(client, CONNECTION_ID, {
      task: "result_analyze",
      intent: "Summarize",
      safety: READ_ONLY_SAFETY,
    });
    const r4 = await streamChatTurn(client, "chat-1", { message: "Why?" });

    for (const r of [r1, r2, r3, r4]) expect(r.bodyUsed).toBe(false);
    expect(seenSafety).toEqual(READ_ONLY_SAFETY);
  });

  it("covers optimize, task, chat CRUD, schema-change dry-run/register, and sql/migration", async () => {
    server.use(
      http.post(`${base}/${CONNECTION_ID}/optimize`, () => HttpResponse.json(aiOptimizeResponse)),
      http.post(`${base}/${CONNECTION_ID}/task`, () => HttpResponse.json(aiContextTaskResponse)),
      http.get(`${base}/${CONNECTION_ID}/chat/sessions`, () =>
        HttpResponse.json(aiChatSessionList)
      ),
      http.post(`${base}/${CONNECTION_ID}/chat/sessions`, () =>
        HttpResponse.json(aiChatSession, { status: 201 })
      ),
      http.get(`${base}/chat/sessions`, () => HttpResponse.json(aiChatSessionList)),
      http.get(`${base}/chat/sessions/chat-1`, () => HttpResponse.json(aiChatSession)),
      http.delete(`${base}/chat/sessions/chat-1`, () => new HttpResponse(null, { status: 204 })),
      http.post(`${base}/${CONNECTION_ID}/schema-change`, async ({ request }) => {
        const body = (await request.json()) as { dry_run?: boolean };
        return HttpResponse.json(body.dry_run ? aiSchemaChangePreview : appliedMigrationResult);
      }),
      http.post(`${base}/${CONNECTION_ID}/sql/migration`, () =>
        HttpResponse.json(aiSqlMigrationResponse)
      )
    );

    expect(
      (await optimizeAiQuery(client, CONNECTION_ID, { sql: "SELECT 1" })).suggestions.indexes
    ).toHaveLength(1);
    expect(
      (
        await runAiTask(client, CONNECTION_ID, {
          task: "result_analyze",
          intent: "Summarize",
          safety: READ_ONLY_SAFETY,
        })
      ).summary
    ).toBe("Revenue grew steadily across the period.");
    expect((await listConnectionChatSessions(client, CONNECTION_ID)).total).toBe(1);
    expect((await createChatSession(client, CONNECTION_ID, {})).session_id).toBe("chat-1");
    expect((await listWorkspaceChatSessions(client)).total).toBe(1);
    expect((await getChatSession(client, "chat-1")).turns).toHaveLength(2);
    await expect(deleteChatSession(client, "chat-1")).resolves.toBeUndefined();

    const preview = await registerAiSchemaChange(client, CONNECTION_ID, {
      action: "add_column",
      table_name: "users",
      dry_run: true,
    });
    expect(preview.dry_run).toBe(true);

    const applied = await registerAiSchemaChange(client, CONNECTION_ID, {
      action: "add_column",
      table_name: "users",
      dry_run: false,
      apply_mode: "pending",
    });
    expect(applied.status).toBe("applied");

    expect(
      (
        await registerAiSqlMigration(client, CONNECTION_ID, {
          label: "Add orders index",
          sql: "CREATE INDEX idx_orders_user_id ON public.orders (user_id);",
        })
      ).advisory_only
    ).toBe(true);
  });
});
