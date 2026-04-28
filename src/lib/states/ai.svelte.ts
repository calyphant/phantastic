/**
 * src/lib/states/ai.svelte.ts
 *
 * AI feature state: quota gating, SQL generation sessions, and explain sessions.
 *
 * ── Quota gate ────────────────────────────────────────────────────────────────
 * generateSql() and explainSql() now lazily call loadQuota() if quota has not
 * been loaded yet. Components should still call loadQuota() on mount so the
 * UI (quota badge, upgrade prompt) is populated before the user tries to
 * generate — the lazy guard is a safety net, not a substitute.
 *
 * ── Schema cache prerequisite ────────────────────────────────────────────────
 * generateSql() and explainSql() require the schema cache to be synced on the
 * backend. If the API returns 400 "schema cache not ready", call the loading
 * prompt and do not retry the AI call automatically.
 *
 * ── Session model ─────────────────────────────────────────────────────────────
 * A "session" is a single in-flight SSE stream. Only one SQL generation and one
 * explain session can be active at a time (enforced by the state).
 * Callers should use the session helpers below rather than calling ai.ts directly.
 *
 * ── SSE stream lifecycle ─────────────────────────────────────────────────────
 * 1. Start session  → sets sqlSession.streaming = true, clears previous output.
 * 2. Chunks arrive  → appended to sqlSession.sql (or explainSession.explanation).
 * 3. done event     → streaming = false, decrement quota remaining.
 * 4. error event    → streaming = false, set error string.
 * 5. cancelSql()    → aborts the reader; streaming = false (no quota consumed).
 *
 * Uses the shared parseSSEStream() from $lib/utils/sse internally.
 */

import type { AiStatus, AiQuota } from "$lib/api/types.js";

// ─── Session shape ────────────────────────────────────────────────────────────

type SqlSession = {
  connectionId: string;
  prompt: string;
  /** Accumulated SQL text as chunks arrive. */
  sql: string;
  streaming: boolean;
  error: string | null;
  /** Reader held to allow cancellation. */
  _reader: ReadableStreamDefaultReader<string> | null;
};

type ExplainSession = {
  connectionId: string;
  sql: string;
  /** Accumulated explanation text as chunks arrive. */
  explanation: string;
  streaming: boolean;
  error: string | null;
  _reader: ReadableStreamDefaultReader<string> | null;
};

// ─── State ────────────────────────────────────────────────────────────────────

export const aiState = $state({
  status: null as AiStatus | null,
  quota: null as AiQuota | null,
  loadingStatus: false,
  loadingQuota: false,

  sqlSession: null as SqlSession | null,
  explainSession: null as ExplainSession | null,

  // ── Derived ────────────────────────────────────────────────────────────

  get available(): boolean {
    return aiState.status?.available === true;
  },

  get quotaExhausted(): boolean {
    if (!aiState.quota) return false;
    if (aiState.quota.unlimited) return false;
    return aiState.quota.remaining <= 0;
  },

  get quotaRemaining(): number {
    return aiState.quota?.remaining ?? 0;
  },

  get isSqlStreaming(): boolean {
    return aiState.sqlSession?.streaming === true;
  },

  get isExplainStreaming(): boolean {
    return aiState.explainSession?.streaming === true;
  },

  // ── Quota / status ────────────────────────────────────────────────────

  async loadStatus(token: string): Promise<void> {
    aiState.loadingStatus = true;
    try {
      const { ai } = await import("$lib/api/index.js");
      const result = await ai.getAiStatus({ token });
      if (result.ok) aiState.status = result.data;
    } finally {
      aiState.loadingStatus = false;
    }
  },

  async loadQuota(token: string): Promise<void> {
    aiState.loadingQuota = true;
    try {
      const { ai } = await import("$lib/api/index.js");
      const result = await ai.getAiQuota({ token });
      if (result.ok) aiState.quota = result.data;
    } finally {
      aiState.loadingQuota = false;
    }
  },

  // ── SQL generation session ─────────────────────────────────────────────

  /**
   * Start a SQL generation stream.
   *
   * Quota is always checked before streaming. If quota has not been loaded yet
   * (aiState.quota === null), it is lazily fetched first. Components should
   * still call loadQuota() on mount so the upgrade prompt is visible in the UI
   * before the user tries to generate — this lazy load is a correctness
   * safeguard, not an excuse to skip the mount-time fetch.
   *
   * Returns false immediately if quota is exhausted, a session is already
   * active, or the quota fetch itself fails.
   *
   * The generated SQL accumulates in aiState.sqlSession.sql as chunks arrive.
   */
  async generateSql(
    connectionId: string,
    prompt: string,
    token: string,
    options: { useThinkingModel?: boolean } = {}
  ): Promise<boolean> {
    // ── Lazy quota load guard ──────────────────────────────────────────────
    if (aiState.quota === null) {
      await aiState.loadQuota(token);
      // If loading failed or returned null, bail out safely
      if (aiState.quota === null) return false;
    }

    if (aiState.quotaExhausted) return false;
    if (aiState.isSqlStreaming) return false;

    aiState.sqlSession = {
      connectionId,
      prompt,
      sql: "",
      streaming: true,
      error: null,
      _reader: null,
    };

    try {
      const { ai } = await import("$lib/api/index.js");
      const response = await ai.generateSql(
        connectionId,
        { natural_language: prompt, use_thinking_model: options.useThinkingModel },
        { token }
      );

      if (!response.ok || !response.body) {
        aiState.sqlSession.error = `HTTP ${response.status}`;
        aiState.sqlSession.streaming = false;
        return false;
      }

      const { parseSSEStream } = await import("$lib/utils/sse");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      aiState.sqlSession._reader = reader;

      await parseSSEStream(reader, {
        onChunk: (frame: Record<string, unknown>) => {
          if (frame.type === "chunk" && typeof frame.text === "string") {
            if (aiState.sqlSession) aiState.sqlSession.sql += frame.text;
          }
        },
        onDone: () => {
          if (aiState.sqlSession) {
            aiState.sqlSession.streaming = false;
            aiState.sqlSession._reader = null;
          }
          // Optimistically decrement quota
          if (aiState.quota && !aiState.quota.unlimited) {
            aiState.quota.remaining = Math.max(0, aiState.quota.remaining - 1);
            aiState.quota.used_today += 1;
          }
        },
        onError: (msg: string) => {
          if (aiState.sqlSession) {
            aiState.sqlSession.error = msg;
            aiState.sqlSession.streaming = false;
            aiState.sqlSession._reader = null;
          }
        },
      });

      return true;
    } catch (err) {
      if (aiState.sqlSession) {
        aiState.sqlSession.error = err instanceof Error ? err.message : "Stream failed";
        aiState.sqlSession.streaming = false;
        aiState.sqlSession._reader = null;
      }
      return false;
    }
  },

  /**
   * Cancel an in-flight SQL generation.
   * No server-side cancel — just closes the reader.
   * Quota is NOT consumed for cancelled sessions.
   */
  cancelSql(): void {
    if (aiState.sqlSession?._reader) {
      void aiState.sqlSession._reader.cancel();
      aiState.sqlSession.streaming = false;
      aiState.sqlSession._reader = null;
    }
  },

  clearSqlSession(): void {
    aiState.sqlSession = null;
  },

  // ── SQL explain session ────────────────────────────────────────────────

  /**
   * Start a SQL explain stream.
   *
   * Same lazy quota guard as generateSql(). The explanation accumulates in
   * aiState.explainSession.explanation as chunks arrive.
   */
  async explainSql(
    connectionId: string,
    sql: string,
    token: string,
    options: { useThinkingModel?: boolean } = {}
  ): Promise<boolean> {
    // ── Lazy quota load guard ──────────────────────────────────────────────
    if (aiState.quota === null) {
      await aiState.loadQuota(token);
      if (aiState.quota === null) return false;
    }

    if (aiState.quotaExhausted) return false;
    if (aiState.isExplainStreaming) return false;

    aiState.explainSession = {
      connectionId,
      sql,
      explanation: "",
      streaming: true,
      error: null,
      _reader: null,
    };

    try {
      const { ai } = await import("$lib/api/index.js");
      const response = await ai.explainSql(
        connectionId,
        { sql, use_thinking_model: options.useThinkingModel },
        { token }
      );

      if (!response.ok || !response.body) {
        aiState.explainSession.error = `HTTP ${response.status}`;
        aiState.explainSession.streaming = false;
        return false;
      }

      const { parseSSEStream } = await import("$lib/utils/sse");
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      aiState.explainSession._reader = reader;

      await parseSSEStream(reader, {
        onChunk: (frame: Record<string, unknown>) => {
          if (frame.type === "chunk" && typeof frame.text === "string") {
            if (aiState.explainSession) aiState.explainSession.explanation += frame.text;
          }
        },
        onDone: () => {
          if (aiState.explainSession) {
            aiState.explainSession.streaming = false;
            aiState.explainSession._reader = null;
          }
          if (aiState.quota && !aiState.quota.unlimited) {
            aiState.quota.remaining = Math.max(0, aiState.quota.remaining - 1);
            aiState.quota.used_today += 1;
          }
        },
        onError: (msg: string) => {
          if (aiState.explainSession) {
            aiState.explainSession.error = msg;
            aiState.explainSession.streaming = false;
            aiState.explainSession._reader = null;
          }
        },
      });

      return true;
    } catch (err) {
      if (aiState.explainSession) {
        aiState.explainSession.error = err instanceof Error ? err.message : "Stream failed";
        aiState.explainSession.streaming = false;
        aiState.explainSession._reader = null;
      }
      return false;
    }
  },

  cancelExplain(): void {
    if (aiState.explainSession?._reader) {
      void aiState.explainSession._reader.cancel();
      aiState.explainSession.streaming = false;
      aiState.explainSession._reader = null;
    }
  },

  clearExplainSession(): void {
    aiState.explainSession = null;
  },
});