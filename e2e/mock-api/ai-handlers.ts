import { http, HttpResponse } from "msw";
import type { AiChatSessionResponse, AiStatusResponse } from "#lib/api/index.ts";
import {
  aiChatSession,
  aiContextTaskResponse,
  aiOptimizeResponse,
  aiQuotaHealthy,
  aiSchemaChangePreview,
  aiSqlMigrationResponse,
  aiStatusAvailable,
  aiStreamEvents,
} from "#lib/testing/api/fixtures/ai.ts";
import { appliedMigrationResult } from "#lib/testing/api/fixtures/query.ts";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";

let status: AiStatusResponse = { ...aiStatusAvailable };
let sessions: AiChatSessionResponse[] = [aiChatSession];
let seq = 2;
let schemaCacheNotReady = false;
let chatSessionLimit = false;
let deniedRole = false;

export function resetAiMock(): void {
  status = { ...aiStatusAvailable };
  sessions = [aiChatSession];
  seq = 2;
  schemaCacheNotReady = false;
  chatSessionLimit = false;
  deniedRole = false;
}

export const aiHandlers = [
  http.post("*/__mock/ai", async ({ request }) => {
    const patch = (await request.json()) as {
      status?: Partial<AiStatusResponse>;
      schemaCacheNotReady?: boolean;
      chatSessionLimit?: boolean;
      deniedRole?: boolean;
    };
    if (patch.status) status = { ...status, ...patch.status };
    if (typeof patch.schemaCacheNotReady === "boolean") {
      schemaCacheNotReady = patch.schemaCacheNotReady;
    }
    if (typeof patch.chatSessionLimit === "boolean") {
      chatSessionLimit = patch.chatSessionLimit;
    }
    if (typeof patch.deniedRole === "boolean") {
      deniedRole = patch.deniedRole;
    }
    return new HttpResponse(null, { status: 204 });
  }),

  http.get("*/api/v1/ai/status", () => HttpResponse.json(status)),
  http.get("*/api/v1/ai/quota", () => {
    if (deniedRole) {
      return HttpResponse.json(
        { code: "INSUFFICIENT_ROLE", error: "Insufficient role" },
        { status: 403 }
      );
    }
    return HttpResponse.json(aiQuotaHealthy);
  }),

  http.post("*/api/v1/ai/:connectionId/sql", () => {
    if (schemaCacheNotReady) {
      return HttpResponse.json(
        { code: "SCHEMA_CACHE_NOT_READY", error: "Schema cache is still warming." },
        { status: 400 }
      );
    }
    return sseResponse(aiStreamEvents);
  }),
  http.post("*/api/v1/ai/:connectionId/explain", () =>
    sseResponse([
      { type: "chunk", text: "## Plan summary\n\nReads rows from `public.users`." },
      { type: "done" },
    ])
  ),
  http.post("*/api/v1/ai/:connectionId/optimize", () => {
    if (schemaCacheNotReady) {
      return HttpResponse.json(
        { code: "SCHEMA_CACHE_NOT_READY", error: "Schema cache is still warming." },
        { status: 400 }
      );
    }
    return HttpResponse.json(aiOptimizeResponse);
  }),
  http.post("*/api/v1/ai/:connectionId/task", () => HttpResponse.json(aiContextTaskResponse)),
  http.post("*/api/v1/ai/:connectionId/task/stream", () =>
    sseResponse([{ type: "chunk", text: "Streaming task analysis." }, { type: "done" }])
  ),

  http.get("*/api/v1/ai/chat/sessions", () =>
    HttpResponse.json({ sessions, total: sessions.length })
  ),
  http.get("*/api/v1/ai/:connectionId/chat/sessions", ({ params }) => {
    const filtered = sessions.filter((s) => s.connection_id === params.connectionId);
    return HttpResponse.json({ sessions: filtered, total: filtered.length });
  }),
  http.post("*/api/v1/ai/:connectionId/chat/sessions", ({ params }) => {
    if (chatSessionLimit || sessions.length >= 5) {
      return HttpResponse.json(
        { code: "CHAT_SESSION_LIMIT_REACHED", error: "Session limit reached" },
        { status: 429, headers: { "retry-after": "60" } }
      );
    }
    const created: AiChatSessionResponse = {
      ...aiChatSession,
      session_id: `chat-${seq++}`,
      connection_id: String(params.connectionId),
      turns: [],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    sessions = [created, ...sessions];
    return HttpResponse.json(created, { status: 201 });
  }),
  http.get("*/api/v1/ai/chat/sessions/:sessionId", ({ params }) => {
    const found = sessions.find((s) => s.session_id === params.sessionId);
    if (!found) {
      return HttpResponse.json(
        { code: "CHAT_SESSION_NOT_FOUND", error: "Not found" },
        { status: 404 }
      );
    }
    return HttpResponse.json(found);
  }),
  http.delete("*/api/v1/ai/chat/sessions/:sessionId", ({ params }) => {
    sessions = sessions.filter((s) => s.session_id !== params.sessionId);
    return new HttpResponse(null, { status: 204 });
  }),
  http.post("*/api/v1/ai/chat/sessions/:sessionId/turn", () =>
    sseResponse([{ type: "chunk", text: "Mock AI reply." }, { type: "done" }])
  ),

  http.post("*/api/v1/ai/:connectionId/schema-change", async ({ request }) => {
    if (deniedRole) {
      return HttpResponse.json(
        { code: "INSUFFICIENT_ROLE", error: "Insufficient role" },
        { status: 403 }
      );
    }
    const body = (await request.json()) as { dry_run?: boolean };
    return HttpResponse.json(body.dry_run ? aiSchemaChangePreview : appliedMigrationResult);
  }),
  http.post("*/api/v1/ai/:connectionId/sql/migration", () => {
    if (deniedRole) {
      return HttpResponse.json(
        { code: "INSUFFICIENT_ROLE", error: "Insufficient role" },
        { status: 403 }
      );
    }
    return HttpResponse.json(aiSqlMigrationResponse);
  }),
];
