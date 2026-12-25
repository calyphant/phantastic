import type { Client } from "./client";
import { isApiError, toApiError, type ApiError } from "./errors";
import {
  cancelQueryApiV1QueryConnectionIdCancelPost,
  clearHistoryApiV1QueryConnectionIdHistoryDelete,
  describeResultColumnsApiV1QueryConnectionIdDescribePost,
  executeQueryApiV1QueryConnectionIdExecutePost,
  explainQueryApiV1QueryConnectionIdExplainPost,
  getHistoryApiV1QueryConnectionIdHistoryGet,
  listSavedApiV1QueryConnectionIdSavedGet,
  saveQueryApiV1QueryConnectionIdSavedPost,
  deleteSavedQueryApiV1QueryConnectionIdSavedQueryIdDelete,
} from "./generated/sdk.gen";
import type {
  CancelRequest,
  CancelResponse,
  DescribeRequest,
  DescribeResponse,
  DescribedColumn,
  ExecuteRequest,
  ExecuteResponse,
  ExplainRequest,
  ExplainResponse,
  QueryErrorResponse,
  QueryHistoryItem,
  QueryHistoryResponse,
  QueryRefusalDetail,
  QueryRefusalResponse,
  QueryStreamChunkEvent,
  QueryStreamDoneEvent,
  QueryStreamErrorEvent,
  QueryStreamEvent,
  QueryStreamMetaEvent,
  SaveQueryRequest,
  SavedQueryCreated,
  SavedQueryItem,
  SavedQueryListResponse,
  StatementResult,
  StreamRequest,
} from "./generated/types.gen";

export type {
  CancelRequest,
  CancelResponse,
  DescribeRequest,
  DescribeResponse,
  DescribedColumn,
  ExecuteRequest,
  ExecuteResponse,
  ExplainRequest,
  ExplainResponse,
  QueryErrorResponse,
  QueryHistoryItem,
  QueryHistoryResponse,
  QueryRefusalDetail,
  QueryRefusalResponse,
  QueryStreamChunkEvent,
  QueryStreamDoneEvent,
  QueryStreamErrorEvent,
  QueryStreamEvent,
  QueryStreamMetaEvent,
  SaveQueryRequest,
  SavedQueryCreated,
  SavedQueryItem,
  SavedQueryListResponse,
  StatementResult,
  StreamRequest,
};

// The SQL editor routes (query.md). Every call takes a workspace-scoped client and forwards
// `AbortSignal` all the way to `fetch` (C15). Deprecated `POST /query/{id}/explain-ai` is omitted
// in favor of `POST /ai/{id}/explain` (Phase 7 D13, Q100).

/** Outcome of a query route whose non-2xx bodies (`400`, `409`, `503`) carry typed details. */
export type QueryCallOutcome<T> = { ok: true; data: T } | { ok: false; error: ApiError };

/**
 * `POST /query/{connection_id}/execute`: runs SQL synchronously, or registers DDL as a migration.
 * Uses `throwOnError: false` so callers read `400`/`409`/`503` bodies without losing `detail`.
 */
export async function executeQuery(
  client: Client,
  connectionId: string,
  body: ExecuteRequest,
  signal?: AbortSignal
): Promise<QueryCallOutcome<ExecuteResponse>> {
  const result = await executeQueryApiV1QueryConnectionIdExecutePost({
    client,
    throwOnError: false,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  if (result.error !== undefined || !result.response?.ok) {
    const err = isApiError(result.error)
      ? result.error
      : toApiError(result.error ?? null, result.response);
    return { ok: false, error: err };
  }
  return { ok: true, data: result.data };
}

/**
 * `POST /query/{connection_id}/stream`: returns the raw unread `Response` so callers pipe it
 * straight into `readSse(response, "query", signal)` (D3, C15). Non-2xx responses throw `ApiError`
 * before the body is handed back, keeping `400`/`403`/`429` (`Retry-After`) details intact.
 */
export async function streamQuery(
  client: Client,
  connectionId: string,
  body: StreamRequest,
  signal?: AbortSignal
): Promise<Response> {
  const result = await client.post({
    url: "/api/v1/query/{connection_id}/stream",
    path: { connection_id: connectionId },
    body,
    headers: { accept: "text/event-stream" },
    parseAs: "stream",
    throwOnError: true,
    signal,
  });
  if (!result.response) throw toApiError(null);
  return result.response;
}

/** `POST /query/{connection_id}/cancel`: cancels the running query identified by `pid` from `meta`. */
export async function cancelQuery(
  client: Client,
  connectionId: string,
  body: CancelRequest,
  signal?: AbortSignal
): Promise<CancelResponse> {
  const { data } = await cancelQueryApiV1QueryConnectionIdCancelPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/**
 * `POST /query/{connection_id}/explain`: runs EXPLAIN (or EXPLAIN ANALYZE with `confirm_token`).
 * Uses `throwOnError: false` so `400`/`409`/`503` keep their typed bodies.
 */
export async function explainQuery(
  client: Client,
  connectionId: string,
  body: ExplainRequest,
  signal?: AbortSignal
): Promise<QueryCallOutcome<ExplainResponse>> {
  const result = await explainQueryApiV1QueryConnectionIdExplainPost({
    client,
    throwOnError: false,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  if (result.error !== undefined || !result.response?.ok) {
    const err = isApiError(result.error)
      ? result.error
      : toApiError(result.error ?? null, result.response);
    return { ok: false, error: err };
  }
  return { ok: true, data: result.data };
}

/** `POST /query/{connection_id}/describe`: resolves result column kinds without running the query. */
export async function describeQueryColumns(
  client: Client,
  connectionId: string,
  body: DescribeRequest,
  signal?: AbortSignal
): Promise<DescribeResponse> {
  const { data } = await describeResultColumnsApiV1QueryConnectionIdDescribePost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/** `GET /query/{connection_id}/history`: newest-first history page for the signed-in caller. */
export async function getQueryHistory(
  client: Client,
  connectionId: string,
  query: { limit?: number; offset?: number } = {},
  signal?: AbortSignal
): Promise<QueryHistoryResponse> {
  const { data } = await getHistoryApiV1QueryConnectionIdHistoryGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    query,
    signal,
  });
  return data;
}

/** `DELETE /query/{connection_id}/history`: clears the caller's history on this connection (`204`). */
export async function clearQueryHistory(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<void> {
  await clearHistoryApiV1QueryConnectionIdHistoryDelete({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
}

/** `GET /query/{connection_id}/saved`: returns public queries and queries owned by the caller. */
export async function listSavedQueries(
  client: Client,
  connectionId: string,
  signal?: AbortSignal
): Promise<SavedQueryListResponse> {
  const { data } = await listSavedApiV1QueryConnectionIdSavedGet({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    signal,
  });
  return data;
}

/** `POST /query/{connection_id}/saved`: saves a query (`201`). */
export async function saveQuery(
  client: Client,
  connectionId: string,
  body: SaveQueryRequest,
  signal?: AbortSignal
): Promise<SavedQueryCreated> {
  const { data } = await saveQueryApiV1QueryConnectionIdSavedPost({
    client,
    throwOnError: true,
    path: { connection_id: connectionId },
    body,
    signal,
  });
  return data;
}

/** `DELETE /query/{connection_id}/saved/{query_id}`: deletes a saved query owned by the caller (`204`). */
export async function deleteSavedQuery(
  client: Client,
  connectionId: string,
  queryId: string,
  signal?: AbortSignal
): Promise<void> {
  await deleteSavedQueryApiV1QueryConnectionIdSavedQueryIdDelete({
    client,
    throwOnError: true,
    path: { connection_id: connectionId, query_id: queryId },
    signal,
  });
}
