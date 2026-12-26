import type { Client } from "./client";
import { toApiError } from "./errors";
import {
  createChatSessionEndpointApiV1AiConnectionIdChatSessionsPost,
  deleteChatSessionApiV1AiChatSessionsSessionIdDelete,
  getAiStatusApiV1AiStatusGet,
  getChatSessionApiV1AiChatSessionsSessionIdGet,
  getQuotaStatusApiV1AiQuotaGet,
  listAllChatSessionsApiV1AiChatSessionsGet,
  listChatSessionsForConnectionApiV1AiConnectionIdChatSessionsGet,
  optimizeQueryApiV1AiConnectionIdOptimizePost,
  registerAiSqlMigrationApiV1AiConnectionIdSqlMigrationPost,
  registerAiStructuredSchemaChangeApiV1AiConnectionIdSchemaChangePost,
  runAiTaskApiV1AiConnectionIdTaskPost,
} from "./generated/sdk.gen";
import type {
  AiChatCreateRequest,
  AiChatSessionListResponse,
  AiChatSessionResponse,
  AiChatTurn,
  AiChatTurnRequest,
  AiContextPayload,
  AiContextTaskRequest,
  AiContextTaskResponse,
  AiErrorResponse,
  AiGovernedContext,
  AiOptimizeResponse,
  AiOptimizeSuggestions,
  AiQuotaResponse,
  AiSafetyPolicy,
  AiSqlMigrationRequest,
  AiSqlMigrationResponse,
  AiStatusResponse,
  AiStreamChunkEvent,
  AiStreamDoneEvent,
  AiStreamErrorEvent,
  AiStreamEvent,
  AiStructuredSchemaChangeRequest,
  ExplainSqlRequest,
  NlToSqlRequest,
  OptimizeRequest,
  RateLimitErrorResponse,
  SchemaChangeResult,
  SqlPreviewResponse,
} from "./generated/types.gen";

export type {
  AiChatCreateRequest,
  AiChatSessionListResponse,
  AiChatSessionResponse,
  AiChatTurn,
  AiChatTurnRequest,
  AiContextPayload,
  AiContextTaskRequest,
  AiContextTaskResponse,
  AiErrorResponse,
  AiGovernedContext,
  AiOptimizeResponse,
  AiOptimizeSuggestions,
  AiQuotaResponse,
  AiSafetyPolicy,
  AiSqlMigrationRequest,
  AiSqlMigrationResponse,
  AiStatusResponse,
  AiStreamChunkEvent,
  AiStreamDoneEvent,
  AiStreamErrorEvent,
  AiStreamEvent,
  AiStructuredSchemaChangeRequest,
  ExplainSqlRequest,
  NlToSqlRequest,
  OptimizeRequest,
  RateLimitErrorResponse,
};

// AI assistant routes (ai.md). Read/assist routes take a workspace-scoped client (or `publicClient`
// for `/ai/status`) and allow viewers and guests (D2, Q97). Mutation routes (`schema-change`,
// `sql/migration`) require `editor`+ and `write`+ API-key scope. All SSE routes return raw unread
// `Response` bodies for `readSse(res, "ai", signal)` (D3, C15).

/**
 * `GET /ai/status`: public availability check including `chat_enabled` (Q96). Call with
 * `publicClient(fetch)` before mounting AI entry points.
 */
export async function getAiStatus(client: Client, signal?: AbortSignal): Promise<AiStatusResponse> {
  const { data } = await getAiStatusApiV1AiStatusGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

/** `GET /ai/quota`: caller's daily AI request quota. Uses `ACCOUNT` or workspace client per route. */
export async function getAiQuota(client: Client, signal?: AbortSignal): Promise<AiQuotaResponse> {
  const { data } = await getQuotaStatusApiV1AiQuotaGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

async function postSse(
  client: Client,
  url: string,
  path: Record<string, string> | undefined,
  body: unknown,
  signal?: AbortSignal
): Promise<Response> {
  const result = await client.post({
    url,
    path,
    body,
    headers: { accept: "text/event-stream" },
    parseAs: "stream",
    throwOnError: true,
    signal,
  });
  if (!result.response) throw toApiError(null);
  return result.response;
}

/** `POST /ai/{connection_id}/sql`: NL→SQL SSE stream (fences stripped server-side, Q101). */
export function streamAiSql(
  client: Client,
  connectionId: string,
  body: NlToSqlRequest,
  signal?: AbortSignal
): Promise<Response> {
  return postSse(
    client,
    "/api/v1/ai/{connection_id}/sql",
    { connection_id: connectionId },
    body,
    signal
  );
}

/** `POST /ai/{connection_id}/explain`: SQL explanation SSE stream (replaces deprecated explain-ai, Q100). */
export function streamAiExplain(
  client: Client,
  connectionId: string,
  body: ExplainSqlRequest,
  signal?: AbortSignal
): Promise<Response> {
  return postSse(
    client,
    "/api/v1/ai/{connection_id}/explain",
    { connection_id: connectionId },
    body,
    signal
  );
}

/** `POST /ai/{connection_id}/optimize`: structured index/rewrite suggestions and warnings. */
export async function optimizeAiQuery(
  client: Client,
  connectionId: string,
  body: OptimizeRequest,
  signal?: AbortSignal
): Promise<AiOptimizeResponse> {
  const { data } = await optimizeQueryApiV1AiConnectionIdOptimizePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/** `POST /ai/{connection_id}/task`: structured context-governed AI task response (`ai.v1`). */
export async function runAiTask(
  client: Client,
  connectionId: string,
  body: AiContextTaskRequest,
  signal?: AbortSignal
): Promise<AiContextTaskResponse> {
  const { data } = await runAiTaskApiV1AiConnectionIdTaskPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/** `POST /ai/{connection_id}/task/stream`: streamed context-governed AI task SSE response. */
export function streamAiTask(
  client: Client,
  connectionId: string,
  body: AiContextTaskRequest,
  signal?: AbortSignal
): Promise<Response> {
  return postSse(
    client,
    "/api/v1/ai/{connection_id}/task/stream",
    { connection_id: connectionId },
    body,
    signal
  );
}

/** `GET /ai/{connection_id}/chat/sessions`: caller's chat sessions for one connection. */
export async function listConnectionChatSessions(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<AiChatSessionListResponse> {
  const { data } = await listChatSessionsForConnectionApiV1AiConnectionIdChatSessionsGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

/** `POST /ai/{connection_id}/chat/sessions`: creates a chat session storing governed context once (`201`). */
export async function createChatSession(
  client: Client,
  connectionId: string,
  body: AiChatCreateRequest,
  signal?: AbortSignal
): Promise<AiChatSessionResponse> {
  const { data } = await createChatSessionEndpointApiV1AiConnectionIdChatSessionsPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/** `GET /ai/chat/sessions`: caller's recent chat sessions across the workspace. */
export async function listWorkspaceChatSessions(
  client: Client,
  signal?: AbortSignal
): Promise<AiChatSessionListResponse> {
  const { data } = await listAllChatSessionsApiV1AiChatSessionsGet({
    client,
    throwOnError: true,
    signal,
  });
  return data;
}

/** `GET /ai/chat/sessions/{session_id}`: loads one chat session and its transcript. */
export async function getChatSession(
  client: Client,
  sessionId: string,
  signal?: AbortSignal
): Promise<AiChatSessionResponse> {
  const { data } = await getChatSessionApiV1AiChatSessionsSessionIdGet({
    client,
    throwOnError: true,
    path: { session_id: sessionId },
    signal,
  });
  return data;
}

/** `DELETE /ai/chat/sessions/{session_id}`: deletes a chat session (`204`). */
export async function deleteChatSession(
  client: Client,
  sessionId: string,
  signal?: AbortSignal
): Promise<void> {
  await deleteChatSessionApiV1AiChatSessionsSessionIdDelete({
    client,
    throwOnError: true,
    path: { session_id: sessionId },
    signal,
  });
}

/** `POST /ai/chat/sessions/{session_id}/turn`: streams one chat turn over SSE. */
export function streamChatTurn(
  client: Client,
  sessionId: string,
  body: AiChatTurnRequest,
  signal?: AbortSignal
): Promise<Response> {
  return postSse(
    client,
    "/api/v1/ai/chat/sessions/{session_id}/turn",
    { session_id: sessionId },
    body,
    signal
  );
}

/**
 * `POST /ai/{connection_id}/schema-change`: when `dry_run: true`, returns `SqlPreviewResponse`
 * (Q99); otherwise returns `SchemaChangeResult`. Requires `editor`+ role and `write`+ API key scope.
 */
export async function registerAiSchemaChange(
  client: Client,
  connectionId: string,
  body: AiStructuredSchemaChangeRequest & { dry_run: true },
  signal?: AbortSignal
): Promise<SqlPreviewResponse>;
export async function registerAiSchemaChange(
  client: Client,
  connectionId: string,
  body: AiStructuredSchemaChangeRequest & { dry_run?: false },
  signal?: AbortSignal
): Promise<SchemaChangeResult>;
export async function registerAiSchemaChange(
  client: Client,
  connectionId: string,
  body: AiStructuredSchemaChangeRequest,
  signal?: AbortSignal
): Promise<SchemaChangeResult | SqlPreviewResponse>;
export async function registerAiSchemaChange(
  client: Client,
  connectionId: string,
  body: AiStructuredSchemaChangeRequest,
  signal?: AbortSignal
): Promise<SchemaChangeResult | SqlPreviewResponse> {
  const { data } = await registerAiStructuredSchemaChangeApiV1AiConnectionIdSchemaChangePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/**
 * `POST /ai/{connection_id}/sql/migration`: registers AI-generated SQL as a pending migration.
 * Requires `editor`+ role and `write`+ API-key scope (D22, Q97).
 */
export async function registerAiSqlMigration(
  client: Client,
  connectionId: string,
  body: AiSqlMigrationRequest,
  signal?: AbortSignal
): Promise<AiSqlMigrationResponse> {
  const { data } = await registerAiSqlMigrationApiV1AiConnectionIdSqlMigrationPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}
