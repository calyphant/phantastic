// src/lib/api/query.ts
/**
 * Calyphant API — Query Editor
 *
 * Covers:
 *  - POST /api/v1/query/:conn_id/execute
 *  - POST /api/v1/query/:conn_id/stream       (async generator via SSE)
 *  - POST /api/v1/query/:conn_id/cancel
 *  - POST /api/v1/query/:conn_id/explain
 *  - POST /api/v1/query/:conn_id/describe
 *  - GET/DELETE /api/v1/query/:conn_id/history
 *  - GET/POST/DELETE /api/v1/query/:conn_id/saved
 */

import { get, post, del, streamSSE } from './client.ts';

// ─── Execute ──────────────────────────────────────────────────────────────────

export interface ExecuteQueryInput {
	sql: string;
	timeout?: number;
	max_rows?: number;
}

export interface QueryResult {
	columns: string[];
	rows: Record<string, unknown>[];
	row_count: number;
	/** true when results were capped at max_rows — use streaming for full dataset. */
	truncated: boolean;
	duration_ms: number;
	/** Populated on query error; HTTP status is still 200. */
	error: string | null;
}

/**
 * Execute a SQL query and return paginated results.
 *
 * Note: query errors come back as HTTP 200 with `error` populated — they are
 * NOT thrown as CalyphantError. Check `result.error` after every call.
 */
export function executeQuery(
	connection_id: string,
	input: ExecuteQueryInput
): Promise<QueryResult> {
	return post<QueryResult>(`/api/v1/query/${connection_id}/execute`, input);
}

// ─── Stream ───────────────────────────────────────────────────────────────────

export interface StreamQueryInput {
	sql: string;
	chunk_size?: number;
	execution_timeout_seconds?: number;
}

/** Emitted before chunks — contains the backend PID for cancellation. */
export interface StreamMeta {
	type: 'meta';
	pid: number;
}

export interface StreamChunk {
	type: 'chunk';
	chunk: number;
	columns: string[];
	rows: Record<string, unknown>[];
	count: number;
}

export interface StreamDone {
	type: 'done';
}

export interface StreamError {
	type: 'error';
	error: string;
}

export type StreamEvent = StreamMeta | StreamChunk | StreamDone | StreamError;

/**
 * Stream large query results as Server-Sent Events.
 *
 * Returns an AsyncGenerator — iterate with `for await...of`.
 * Pass an AbortSignal to cancel mid-stream.
 *
 * Always read the first `meta` event to obtain `pid` for cancellation.
 *
 * @example
 * ```ts
 * const abort = new AbortController();
 * let pid: number | null = null;
 *
 * for await (const event of streamQuery(connId, { sql }, abort.signal)) {
 *   if (event.type === 'meta') { pid = event.pid; }
 *   if (event.type === 'chunk') { appendRows(event.rows); }
 *   if (event.type === 'done') { break; }
 *   if (event.type === 'error') { showError(event.error); break; }
 * }
 * ```
 */
export function streamQuery(
	connection_id: string,
	input: StreamQueryInput,
	signal?: AbortSignal
): AsyncGenerator<StreamEvent, void, unknown> {
	return streamSSE<StreamEvent>(`/api/v1/query/${connection_id}/stream`, input, signal);
}

// ─── Cancel ───────────────────────────────────────────────────────────────────

export interface CancelQueryInput {
	pid: number;
}

export interface CancelQueryResponse {
	cancelled: boolean;
	pid: number;
	message: string;
}

/** Cancel a running query by its PostgreSQL backend PID (from StreamMeta). */
export function cancelQuery(
	connection_id: string,
	input: CancelQueryInput
): Promise<CancelQueryResponse> {
	return post<CancelQueryResponse>(`/api/v1/query/${connection_id}/cancel`, input);
}

// ─── Explain ──────────────────────────────────────────────────────────────────

export interface ExplainQueryInput {
	sql: string;
	analyze?: boolean;
	buffers?: boolean;
}

export interface ExplainResponse {
	plan: unknown[];
	text_plan: string;
	analyzed: boolean;
}

/** Run EXPLAIN or EXPLAIN ANALYZE on a query. */
export function explainQuery(
	connection_id: string,
	input: ExplainQueryInput
): Promise<ExplainResponse> {
	return post<ExplainResponse>(`/api/v1/query/${connection_id}/explain`, input);
}

// ─── Describe ─────────────────────────────────────────────────────────────────

export type ColumnKind = 'numeric' | 'temporal' | 'categorical';

export interface ColumnMeta {
	name: string;
	pg_type: string;
	kind: ColumnKind;
	nullable: boolean;
}

export interface DescribeResponse {
	columns: ColumnMeta[];
}

/** Get column type metadata for a query's result set without executing it. */
export function describeQuery(
	connection_id: string,
	sql: string
): Promise<DescribeResponse> {
	return post<DescribeResponse>(`/api/v1/query/${connection_id}/describe`, { sql });
}

// ─── History ──────────────────────────────────────────────────────────────────

export interface QueryHistoryItem {
	id: string;
	sql: string;
	duration_ms: number;
	row_count: number;
	error: string | null;
	executed_at: string;
}

export interface QueryHistoryResponse {
	history: QueryHistoryItem[];
}

export interface QueryHistoryParams {
	limit?: number;
	offset?: number;
	[key: string]: string | number | boolean | null | undefined;
}

/** Get the current user's query execution history for this connection. */
export function getQueryHistory(
	connection_id: string,
	params?: QueryHistoryParams
): Promise<QueryHistoryResponse> {
	return get<QueryHistoryResponse>(`/api/v1/query/${connection_id}/history`, params);
}

/** Clear all query history for this user + connection (204). */
export function clearQueryHistory(connection_id: string): Promise<null> {
	return del<null>(`/api/v1/query/${connection_id}/history`);
}

// ─── Saved queries ────────────────────────────────────────────────────────────

export interface SavedQuery {
	id: string;
	name: string;
	description: string | null;
	sql: string;
	tags: string[];
	is_public: boolean;
	created_at: string;
}

export interface SavedQueryListResponse {
	saved: SavedQuery[];
}

/** List saved queries for the workspace. */
export function listSavedQueries(connection_id: string): Promise<SavedQueryListResponse> {
	return get<SavedQueryListResponse>(`/api/v1/query/${connection_id}/saved`);
}

export interface SaveQueryInput {
	name: string;
	sql: string;
	description?: string;
	tags?: string[];
	is_public?: boolean;
}

export interface SaveQueryResponse {
	id: string;
	name: string;
}

/** Save a query to the workspace. */
export function saveQuery(
	connection_id: string,
	input: SaveQueryInput
): Promise<SaveQueryResponse> {
	return post<SaveQueryResponse>(`/api/v1/query/${connection_id}/saved`, input);
}

/** Delete a saved query (204). */
export function deleteSavedQuery(connection_id: string, query_id: string): Promise<null> {
	return del<null>(`/api/v1/query/${connection_id}/saved/${query_id}`);
}
