/**
 * src/lib/states/query.svelte.ts
 *
 * SQL query session state — SSE streaming lifecycle, pid tracking, history,
 * and saved query management.
 *
 * ── Stream session model ──────────────────────────────────────────────────────
 * A "session" wraps a single in-flight streamQuery() SSE connection.
 * Only one stream session can be active per connection at a time (the UI
 * disables "Run" while streaming is true).
 *
 * Lifecycle:
 * 1. startStream(connectionId, sql, token)
 * → sets session.streaming = true, clears previous rows.
 * 2. meta frame arrives → session.pid is stored for cancellation.
 * 3. chunk frames arrive → rows appended to session.rows.
 * 4. done frame / stream close → session.streaming = false.
 * 5. error frame → session.error set, streaming = false.
 * 6. cancelStream() → calls cancelQuery(pid) then aborts the reader.
 * If pid is not yet known (meta not received), only the reader is aborted.
 *
 * ── Non-streaming execute ─────────────────────────────────────────────────────
 * execute() wraps executeQuery() for standard (non-SSE) execution.
 * Use this for queries expected to return < tier row limit.
 * Use startStream() for large tables or when truncated: true is anticipated.
 * Check queryState.isTruncated after execute() — it derives from lastResult.truncated.
 *
 * ── History ───────────────────────────────────────────────────────────────────
 * Call queryState.loadHistory(connectionId, token) on workbench mount.
 * History is NOT invalidated by WS events — it's a pull-only log.
 *
 * ── Saved queries ─────────────────────────────────────────────────────────────
 * Call queryState.loadSaved(connectionId, token) on workbench mount.
 * saveQuery() / deleteQuery() optimistically update local state.
 */

import type {
  QueryExecuteResponse,
  QueryHistoryItem,
  SavedQuery,
  SaveQueryParams,
} from "$lib/api/types.js";

// ─── Session shape ────────────────────────────────────────────────────────────

type StreamSession = {
  connectionId: string;
  sql: string;
  /** Columns from the first chunk frame. */
  columns: string[];
  /** Accumulated rows across all chunk frames. */
  rows: Record<string, unknown>[];
  /** Backend PID — available after the meta frame. Needed for cancelStream(). */
  pid: number | null;
  streaming: boolean;
  error: string | null;
  /** Total rows received so far (sum of count across chunks). */
  rowsReceived: number;
  /** Duration in ms from first chunk to done (populated on completion). */
  durationMs: number | null;
  /** Reader held to allow cancellation. */
  _reader: ReadableStreamDefaultReader<string> | null;
  /** Timestamp when stream started (for duration calculation). */
  _startedAt: number;
};

// ─── State ────────────────────────────────────────────────────────────────────

export const queryState = $state({
  // ── Execute (non-streaming) result ────────────────────────────────────────
  lastResult: null as QueryExecuteResponse | null,
  executing: false,

  // ── Stream session ────────────────────────────────────────────────────────
  session: null as StreamSession | null,

  // ── History ───────────────────────────────────────────────────────────────
  history: [] as QueryHistoryItem[],
  loadingHistory: false,

  // ── Saved queries ──────────────────────────────────────────────────────────
  saved: [] as SavedQuery[],
  loadingSaved: false,

  error: null as string | null,

  _connectionId: null as string | null,
  _token: null as string | null,

  // ── Derived ────────────────────────────────────────────────────────────────

  get isStreaming(): boolean {
    return queryState.session?.streaming === true;
  },

  get streamRows(): Record<string, unknown>[] {
    return queryState.session?.rows ?? [];
  },

  get streamColumns(): string[] {
    return queryState.session?.columns ?? [];
  },

  get streamPid(): number | null {
    return queryState.session?.pid ?? null;
  },

  /**
   * FIX: was not exposed as a derived getter — components had to read
   * queryState.lastResult?.truncated directly, making it easy to miss.
   *
   * True when the last execute() result was clamped to the tier row limit.
   * When true: prompt the user to refine their query or use streaming.
   */
  get isTruncated(): boolean {
    return queryState.lastResult?.truncated ?? false;
  },

  // ── Non-streaming execute ──────────────────────────────────────────────────

  /**
   * Execute a SQL query using the standard (non-SSE) endpoint.
   * For large datasets, use startStream() instead.
   * The result is stored in queryState.lastResult.
   * Check queryState.isTruncated after this call.
   * Returns the result directly for callers that need to inspect it immediately.
   */
  async execute(
    connectionId: string,
    sql: string,
    token: string,
    requestedLimit = 500
  ): Promise<QueryExecuteResponse | null> {
    queryState._connectionId = connectionId;
    queryState._token = token;
    queryState.executing = true;
    queryState.error = null;

    try {
      const { query } = await import("$lib/api/index.js");
      const result = await query.executeQuery(
        connectionId,
        { sql, requested_limit: requestedLimit },
        { token }
      );

      if (result.ok) {
        queryState.lastResult = result.data;
        // SQL errors return HTTP 200 with error set — surface them
        if (result.data.error) {
          queryState.error = result.data.error;
        }
        return result.data;
      } else {
        queryState.error = result.error.error;
        return null;
      }
    } finally {
      queryState.executing = false;
    }
  },

  // ── Streaming execute ──────────────────────────────────────────────────────

  /**
   * Start an SSE streaming query.
   *
   * Rows accumulate in queryState.session.rows as chunks arrive.
   * The backend PID is stored in queryState.session.pid after the meta frame —
   * it is used by cancelStream() to send a server-side cancel signal.
   *
   * Returns false immediately if a stream is already active.
   */
  async startStream(
    connectionId: string,
    sql: string,
    token: string,
    chunkSize = 500
  ): Promise<boolean> {
    if (queryState.isStreaming) return false;

    queryState._connectionId = connectionId;
    queryState._token = token;
    queryState.error = null;

    queryState.session = {
      connectionId,
      sql,
      columns: [],
      rows: [],
      pid: null,
      streaming: true,
      error: null,
      rowsReceived: 0,
      durationMs: null,
      _reader: null,
      _startedAt: Date.now(),
    };

    try {
      const { query } = await import("$lib/api/index.js");
      const response = await query.streamQuery(
        connectionId,
        { sql, chunk_size: chunkSize },
        { token }
      );

      if (!response.ok || !response.body) {
        if (queryState.session) {
          queryState.session.error = `HTTP ${response.status}`;
          queryState.session.streaming = false;
        }
        return false;
      }

      const { parseSSEStream } = await import("$lib/utils/sse");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();

      if (queryState.session) {
        queryState.session._reader = reader;
      }

      await parseSSEStream(reader, {
        onChunk: (frame: Record<string, unknown>) => {
          if (!queryState.session) return;

          // meta frame — store PID for cancellation
          if (frame.type === "meta" && typeof frame.pid === "number") {
            queryState.session.pid = frame.pid;
            return;
          }

          // chunk frame — accumulate rows
          if (frame.type === "chunk") {
            if (Array.isArray(frame.columns) && queryState.session.columns.length === 0) {
              queryState.session.columns = frame.columns as string[];
            }
            if (Array.isArray(frame.rows)) {
              // Svelte 5 proxy array mutation — vastly outperforms spreading for big arrays
              queryState.session.rows.push(...(frame.rows as Record<string, unknown>[]));

              queryState.session.rowsReceived += typeof frame.count === "number"
                ? frame.count
                : (frame.rows as unknown[]).length;
            }
          }
        },

        onDone: () => {
          if (queryState.session) {
            queryState.session.durationMs = Date.now() - queryState.session._startedAt;
            queryState.session.streaming = false;
            queryState.session._reader = null;
          }
        },

        onError: (msg: string) => {
          if (queryState.session) {
            queryState.session.error = msg;
            queryState.session.streaming = false;
            queryState.session._reader = null;
          }
          queryState.error = msg;
        },
      });

      return true;
    } catch (err) {
      if (queryState.session) {
        queryState.session.error = err instanceof Error ? err.message : "Stream failed";
        queryState.session.streaming = false;
        queryState.session._reader = null;
      }
      return false;
    }
  },

  /**
   * Cancel an in-flight stream.
   *
   * If the meta frame has been received, sends a server-side cancel signal via
   * POST /query/{id}/cancel before closing the reader. If the PID is not yet
   * known (meta not received), only the reader is aborted — the backend query
   * will time out on its own.
   */
  async cancelStream(): Promise<void> {
    if (!queryState.session) return;

    const { pid, connectionId, _reader } = queryState.session;

    // Send server-side cancel if we have the PID
    if (pid && connectionId && queryState._token) {
      try {
        const { query } = await import("$lib/api/index.js");
        await query.cancelQuery(connectionId, pid, { token: queryState._token });
      } catch {
        // Fire-and-forget — don't block the reader abort on cancel failure
      }
    }

    // Abort the reader
    if (_reader) {
      void _reader.cancel();
    }

    queryState.session.streaming = false;
    queryState.session._reader = null;
  },

  clearSession(): void {
    queryState.session = null;
    queryState.lastResult = null;
    queryState.error = null;
  },

  // ── History ────────────────────────────────────────────────────────────────

  async loadHistory(
    connectionId: string,
    token: string,
    limit = 50
  ): Promise<void> {
    queryState._connectionId = connectionId;
    queryState._token = token;
    queryState.loadingHistory = true;
    try {
      const { query } = await import("$lib/api/index.js");
      const result = await query.getQueryHistory(connectionId, { token }, { limit });
      if (result.ok) {
        queryState.history = result.data.history;
      }
    } finally {
      queryState.loadingHistory = false;
    }
  },

  async clearHistory(connectionId: string, token: string): Promise<void> {
    const { query } = await import("$lib/api/index.js");
    const result = await query.clearQueryHistory(connectionId, { token });
    if (result.ok) {
      queryState.history = [];
    }
  },

  // ── Saved queries ──────────────────────────────────────────────────────────

  async loadSaved(connectionId: string, token: string): Promise<void> {
    queryState.loadingSaved = true;
    try {
      const { query } = await import("$lib/api/index.js");
      const result = await query.listSavedQueries(connectionId, { token });
      if (result.ok) {
        queryState.saved = result.data.saved_queries;
      }
    } finally {
      queryState.loadingSaved = false;
    }
  },

  async saveQuery(
    connectionId: string,
    params: SaveQueryParams,
    token: string
  ): Promise<SavedQuery | null> {
    const { query } = await import("$lib/api/index.js");
    const result = await query.saveQuery(connectionId, params, { token });
    if (result.ok) {
      // Prepend optimistically
      queryState.saved = [result.data, ...queryState.saved];
      return result.data;
    }
    return null;
  },

  async deleteQuery(
    connectionId: string,
    queryId: string,
    token: string
  ): Promise<boolean> {
    const { query } = await import("$lib/api/index.js");
    const result = await query.deleteSavedQuery(connectionId, queryId, { token });
    if (result.ok) {
      queryState.saved = queryState.saved.filter((q) => q.id !== queryId);
      return true;
    }
    return false;
  },
});