import {
  classifyQueryFailure,
  explainQuery,
  type Client,
  type ExplainRequest,
  type ExplainResponse,
  type QueryRefusalCode,
} from "#lib/api/index.ts";
import {
  challengeFromQueryError,
  type Challenge,
} from "#lib/features/confirm/confirm-token.svelte.ts";

// State machine for `POST /query/{id}/explain` routing `analyze: true` through the exact same
// confirmation token flow as `execute` (Phase 7 D8, D12).

export type ExplainState =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "ready"; sql: string; response: ExplainResponse }
  | {
      kind: "needs_confirmation";
      sql: string;
      challenge: Challenge;
      reopened: boolean;
      request: ExplainRequest;
    }
  | { kind: "refused"; sql: string; code: QueryRefusalCode; message: string }
  | { kind: "lock_contention"; sql: string; message: string; migrationId: string | null }
  | { kind: "unavailable"; sql: string; message: string }
  | { kind: "error"; sql: string; message: string };

export class QueryExplainController {
  state = $state<ExplainState>({ kind: "idle" });
  #controller: AbortController | null = null;
  #client: () => Client;
  #connectionId: () => string;

  constructor(client: () => Client, connectionId: () => string) {
    this.#client = client;
    this.#connectionId = connectionId;
  }

  get busy(): boolean {
    return this.state.kind === "loading";
  }

  abort(): void {
    this.#controller?.abort();
    this.#controller = null;
    if (this.state.kind === "loading") this.state = { kind: "idle" };
  }

  async explain(
    input: {
      sql: string;
      analyze: boolean;
      buffers: boolean;
      confirmToken?: string | null;
    },
    signal?: AbortSignal
  ): Promise<ExplainState> {
    if (this.busy) return this.state;
    const request: ExplainRequest = {
      sql: input.sql,
      analyze: input.analyze,
      buffers: input.analyze ? input.buffers : false,
      ...(input.confirmToken ? { confirm_token: input.confirmToken } : {}),
    };
    const controller = new AbortController();
    this.#controller = controller;
    const onExternalAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener("abort", onExternalAbort, { once: true });
    this.state = { kind: "loading" };

    try {
      const outcome = await explainQuery(
        this.#client(),
        this.#connectionId(),
        request,
        controller.signal
      );
      if (controller.signal.aborted) {
        if (this.#controller === controller && this.state.kind === "loading") {
          this.state = { kind: "idle" };
        }
        return this.state;
      }

      if (outcome.ok) {
        this.state = { kind: "ready", sql: input.sql, response: outcome.data };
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
        };
      } else if (failure.kind === "apply_lock") {
        this.state = {
          kind: "lock_contention",
          sql: input.sql,
          message: failure.message,
          migrationId: failure.migrationId,
        };
      } else if (failure.kind === "confirmation_unavailable") {
        this.state = { kind: "unavailable", sql: input.sql, message: failure.message };
      } else {
        this.state = { kind: "error", sql: input.sql, message: failure.message };
      }
      return this.state;
    } catch (err) {
      if (controller.signal.aborted) {
        if (this.#controller === controller && this.state.kind === "loading") {
          this.state = { kind: "idle" };
        }
        return this.state;
      }
      this.state = { kind: "error", sql: input.sql, message: classifyQueryFailure(err).message };
      return this.state;
    } finally {
      signal?.removeEventListener("abort", onExternalAbort);
      if (this.#controller === controller) this.#controller = null;
    }
  }

  confirm(token: string, signal?: AbortSignal): Promise<ExplainState> {
    if (this.state.kind !== "needs_confirmation") return Promise.resolve(this.state);
    const req = this.state.request;
    return this.explain(
      {
        sql: req.sql,
        analyze: Boolean(req.analyze),
        buffers: Boolean(req.buffers),
        confirmToken: token,
      },
      signal
    );
  }
}
