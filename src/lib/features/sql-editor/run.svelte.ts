import {
  classifyQueryFailure,
  executeQuery,
  type ApplyMode,
  type Client,
  type ExecuteRequest,
  type QueryRefusalCode,
  type SchemaChangeResult,
  type StatementResult,
} from "#lib/api/index.ts";
import { classifyExecuteResponse, type QueryErrorCodeHint } from "#lib/domain/query/result.ts";
import {
  challengeFromQueryError,
  type Challenge,
} from "#lib/features/confirm/confirm-token.svelte.ts";

// State machine for synchronous `POST /query/{id}/execute` (Phase 7 D4–D9). Enforces duplicate
// flight protection, `requested_limit` clamping (1..50,000), explicit abort on leave, and zero
// automatic retries on confirmation or refusal errors (C14, C15).

export const MIN_QUERY_LIMIT = 1;
export const MAX_QUERY_LIMIT = 50_000;
export const DEFAULT_QUERY_LIMIT = 100;

export function clampQueryLimit(limit: number | null | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit)) return DEFAULT_QUERY_LIMIT;
  return Math.min(MAX_QUERY_LIMIT, Math.max(MIN_QUERY_LIMIT, Math.floor(limit)));
}

export type QueryRunState =
  | { kind: "idle" }
  | { kind: "running"; sql: string }
  | {
      kind: "rows";
      sql: string;
      columns: string[];
      rows: Record<string, unknown>[];
      rowCount: number;
      truncated: boolean;
      durationMs: number;
    }
  | {
      kind: "batch";
      sql: string;
      results: StatementResult[];
      transaction: "committed" | "rolled_back" | null;
      durationMs: number;
      firstErrorIndex: number | null;
    }
  | { kind: "migration"; sql: string; migration: SchemaChangeResult; durationMs: number }
  | {
      kind: "error";
      sql: string;
      error: string;
      errorCode: QueryErrorCodeHint | null;
      isTimeout: boolean;
      durationMs: number;
    }
  | {
      kind: "refused";
      sql: string;
      code: QueryRefusalCode;
      message: string;
      statementCount: number | null;
      statementIndex: number | null;
    }
  | {
      kind: "needs_confirmation";
      sql: string;
      challenge: Challenge;
      reopened: boolean;
      request: ExecuteRequest;
    }
  | { kind: "lock_contention"; sql: string; message: string; migrationId: string | null }
  | { kind: "unavailable"; sql: string; message: string; request: ExecuteRequest }
  | { kind: "role_refused"; sql: string; message: string; allowedRoles: string[] }
  | {
      kind: "access_refused";
      sql: string;
      code:
        | "READ_ONLY_CONNECTION"
        | "ACCESS_UNVERIFIED"
        | "API_KEY_SCOPE_INSUFFICIENT"
        | "QUERY_NOT_OWNED";
      message: string;
      hint: string | null;
    }
  | { kind: "rate_limited"; sql: string; message: string; retryAfter: number | null };

export interface RunInput {
  sql: string;
  requestedLimit: number;
  applyMode: ApplyMode;
  baseSchemaEpoch: number | null;
  downSql?: string | null;
  confirmToken?: string | null;
}

export class QueryRunController {
  state = $state<QueryRunState>({ kind: "idle" });
  #controller: AbortController | null = null;
  #client: () => Client;
  #connectionId: () => string;

  constructor(client: () => Client, connectionId: () => string) {
    this.#client = client;
    this.#connectionId = connectionId;
  }

  get busy(): boolean {
    return this.state.kind === "running";
  }

  abort(): void {
    this.#controller?.abort();
    this.#controller = null;
    if (this.state.kind === "running") this.state = { kind: "idle" };
  }

  async run(input: RunInput, signal?: AbortSignal): Promise<QueryRunState> {
    if (this.busy) return this.state;
    const trimmedDown = input.downSql?.trim();
    const request: ExecuteRequest = {
      sql: input.sql,
      requested_limit: clampQueryLimit(input.requestedLimit),
      apply_mode: input.applyMode,
      base_schema_epoch: input.baseSchemaEpoch,
      ...(trimmedDown ? { down_sql: trimmedDown } : {}),
      ...(input.confirmToken ? { confirm_token: input.confirmToken } : {}),
    };

    const controller = new AbortController();
    this.#controller = controller;
    const onExternalAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", onExternalAbort, { once: true });
    this.state = { kind: "running", sql: input.sql };

    try {
      const outcome = await executeQuery(
        this.#client(),
        this.#connectionId(),
        request,
        controller.signal
      );
      if (controller.signal.aborted) {
        if (this.#controller === controller && this.state.kind === "running") {
          this.state = { kind: "idle" };
        }
        return this.state;
      }

      if (outcome.ok) {
        const classified = classifyExecuteResponse(outcome.data);
        if (classified.kind === "migration") {
          this.state = {
            kind: "migration",
            sql: input.sql,
            migration: classified.migration,
            durationMs: classified.durationMs,
          };
        } else if (classified.kind === "batch") {
          this.state = {
            kind: "batch",
            sql: input.sql,
            results: classified.results,
            transaction: classified.transaction,
            durationMs: classified.durationMs,
            firstErrorIndex: classified.firstErrorIndex,
          };
        } else if (classified.kind === "error") {
          this.state = {
            kind: "error",
            sql: input.sql,
            error: classified.error,
            errorCode: classified.errorCode,
            isTimeout: classified.isTimeout,
            durationMs: classified.durationMs,
          };
        } else {
          this.state = {
            kind: "rows",
            sql: input.sql,
            columns: classified.columns,
            rows: classified.rows,
            rowCount: classified.rowCount,
            truncated: classified.truncated,
            durationMs: classified.durationMs,
          };
        }
        return this.state;
      }

      const failure = classifyQueryFailure(outcome.error);
      if (failure.kind === "confirmation") {
        const challenge = challengeFromQueryError(outcome.error);
        if (challenge) {
          this.state = {
            kind: "needs_confirmation",
            sql: input.sql,
            challenge,
            reopened: failure.code === "CONFIRMATION_INVALID",
            request: { ...request, confirm_token: undefined },
          };
          return this.state;
        }
      }
      if (failure.kind === "refused") {
        this.state = {
          kind: "refused",
          sql: input.sql,
          code: failure.code,
          message: failure.message,
          statementCount: failure.statementCount,
          statementIndex: failure.statementIndex,
        };
      } else if (failure.kind === "apply_lock") {
        this.state = {
          kind: "lock_contention",
          sql: input.sql,
          message: failure.message,
          migrationId: failure.migrationId,
        };
      } else if (failure.kind === "confirmation_unavailable") {
        this.state = {
          kind: "unavailable",
          sql: input.sql,
          message: failure.message,
          request: { ...request, confirm_token: undefined },
        };
      } else if (failure.kind === "role") {
        this.state = {
          kind: "role_refused",
          sql: input.sql,
          message: failure.message,
          allowedRoles: failure.allowedRoles,
        };
      } else if (failure.kind === "access") {
        this.state = {
          kind: "access_refused",
          sql: input.sql,
          code: failure.code,
          message: failure.message,
          hint: failure.hint,
        };
      } else if (failure.kind === "rate_limited") {
        this.state = {
          kind: "rate_limited",
          sql: input.sql,
          message: failure.message,
          retryAfter: failure.retryAfter,
        };
      } else {
        this.state = {
          kind: "error",
          sql: input.sql,
          error: failure.message,
          errorCode: null,
          isTimeout: false,
          durationMs: 0,
        };
      }
      return this.state;
    } catch (err) {
      if (controller.signal.aborted) {
        if (this.#controller === controller && this.state.kind === "running") {
          this.state = { kind: "idle" };
        }
        return this.state;
      }
      const failure = classifyQueryFailure(err);
      this.state = {
        kind: "error",
        sql: input.sql,
        error: failure.message,
        errorCode: null,
        isTimeout: false,
        durationMs: 0,
      };
      return this.state;
    } finally {
      signal?.removeEventListener("abort", onExternalAbort);
      if (this.#controller === controller) this.#controller = null;
    }
  }

  /** Re-submit the exact challenged request with a one-time confirm token (never auto-retried). */
  confirm(token: string, signal?: AbortSignal): Promise<QueryRunState> {
    if (this.state.kind !== "needs_confirmation") return Promise.resolve(this.state);
    const req = this.state.request;
    return this.run(
      {
        sql: req.sql,
        requestedLimit: req.requested_limit ?? DEFAULT_QUERY_LIMIT,
        applyMode: req.apply_mode ?? "now",
        baseSchemaEpoch: req.base_schema_epoch ?? null,
        downSql: req.down_sql ?? null,
        confirmToken: token,
      },
      signal
    );
  }
}
