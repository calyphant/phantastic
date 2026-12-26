import {
  cancelQuery,
  classifyQueryFailure,
  isApiError,
  readSse,
  STREAM_ERROR,
  STREAM_MALFORMED,
  STREAM_TORN,
  streamQuery,
  type Client,
  type QueryRefusalCode,
} from "#lib/api/index.ts";

// Progressive SSE runner for `POST /query/{id}/stream` and `POST /query/{id}/cancel` (Phase 7 D3,
// D11). Stores `pid` in memory only (never URL/storage), handles 429 cooldowns, aborts cleanly on
// cancel/unmount/`pagehide`, and never auto-reconnects (C14, C15).

const DEFAULT_CHUNK_SIZE = 500;
const MIN_CHUNK_SIZE = 100;
const MAX_CHUNK_SIZE = 2000;
const MAX_STREAM_ROWS = 50_000;

export function clampChunkSize(value: number | null | undefined): number {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULT_CHUNK_SIZE;
  return Math.min(MAX_CHUNK_SIZE, Math.max(MIN_CHUNK_SIZE, Math.floor(value)));
}

export type StreamStatus =
  | "idle"
  | "streaming"
  | "cancelling"
  | "done"
  | "cancelled"
  | "torn"
  | "error"
  | "refused"
  | "rate_limited";

export class QueryStreamController {
  status = $state<StreamStatus>("idle");
  columns = $state.raw<string[]>([]);
  rows = $state.raw<Record<string, unknown>[]>([]);
  rowCount = $state(0);
  truncatedByClient = $state(false);
  pid = $state<number | null>(null);
  message = $state<string | null>(null);
  refusalCode = $state<QueryRefusalCode | null>(null);
  retryAfterSeconds = $state(0);

  #controller: AbortController | null = null;
  #cancelController: AbortController | null = null;
  #cooldownTimer: ReturnType<typeof setInterval> | null = null;
  #cancelling = false;
  #cancelFailed = false;
  #client: () => Client;
  #connectionId: () => string;

  constructor(client: () => Client, connectionId: () => string) {
    this.#client = client;
    this.#connectionId = connectionId;
  }

  get active(): boolean {
    return this.status === "streaming" || this.status === "cancelling";
  }

  get rateLimited(): boolean {
    return this.retryAfterSeconds > 0;
  }

  #startCooldown(seconds: number): void {
    this.#clearCooldown();
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const initial = Math.max(1, Math.ceil(seconds));
    this.retryAfterSeconds = initial;
    this.#cooldownTimer = setInterval(() => {
      if (this.retryAfterSeconds <= 1) {
        this.retryAfterSeconds = 0;
        this.#clearCooldown();
      } else {
        this.retryAfterSeconds -= 1;
      }
    }, 1000);
  }

  #clearCooldown(): void {
    if (this.#cooldownTimer !== null) {
      clearInterval(this.#cooldownTimer);
      this.#cooldownTimer = null;
    }
  }

  /** Clear completed/errored stream output before launching a new synchronous run. */
  reset(): void {
    this.#cancelling = false;
    this.#cancelFailed = false;
    this.#controller?.abort();
    this.#controller = null;
    this.#cancelController?.abort();
    this.#cancelController = null;
    this.status = "idle";
    this.columns = [];
    this.rows = [];
    this.rowCount = 0;
    this.truncatedByClient = false;
    this.pid = null;
    this.message = null;
    this.refusalCode = null;
  }

  /** Abort any active stream and release cooldown timers. Safe during SSR and unmount. */
  dispose(): void {
    this.#cancelling = false;
    this.#cancelFailed = false;
    this.#controller?.abort();
    this.#controller = null;
    this.#cancelController?.abort();
    this.#cancelController = null;
    this.#clearCooldown();
  }

  /** Start streaming rows for a single read-only statement. */
  async start(sql: string, chunkSize: number = DEFAULT_CHUNK_SIZE): Promise<void> {
    if (this.active || this.rateLimited) return;
    this.#controller?.abort();
    const controller = new AbortController();
    this.#controller = controller;
    this.#cancelling = false;
    this.#cancelFailed = false;

    this.status = "streaming";
    this.columns = [];
    this.rows = [];
    this.rowCount = 0;
    this.truncatedByClient = false;
    this.pid = null;
    this.message = null;
    this.refusalCode = null;

    try {
      const response = await streamQuery(
        this.#client(),
        this.#connectionId(),
        { sql, chunk_size: clampChunkSize(chunkSize) },
        controller.signal
      );
      for await (const event of readSse(response, "query", controller.signal)) {
        if (controller.signal.aborted) break;
        if (event.type === "meta") {
          this.pid = event.pid;
        } else if (event.type === "chunk") {
          if (this.columns.length === 0 && event.columns.length > 0) {
            this.columns = event.columns;
          }
          const remaining = MAX_STREAM_ROWS - this.rows.length;
          if (remaining > 0) {
            const slice =
              event.rows.length > remaining ? event.rows.slice(0, remaining) : event.rows;
            // Mutate copy minimally via concat on a `$state.raw` array to avoid deep proxy overhead.
            this.rows = this.rows.concat(slice);
            if (event.rows.length > remaining) this.truncatedByClient = true;
          } else {
            this.truncatedByClient = true;
          }
          this.rowCount += event.count;
        } else if (event.type === "done") {
          if (this.status === "streaming") this.status = "done";
        }
      }
    } catch (err) {
      if (this.#controller !== controller) return;
      if (controller.signal.aborted) {
        if (!this.#cancelFailed && this.status === "streaming") this.status = "cancelled";
        return;
      }
      if (isApiError(err)) {
        if (err.code === STREAM_TORN) {
          this.status = "torn";
          this.message = err.message;
          return;
        }
        if (err.code === STREAM_ERROR) {
          // When the user clicked Cancel, the terminal error event from Postgres is expected.
          if (this.#cancelling) {
            this.status = "cancelled";
            return;
          }
          this.status = "error";
          this.message = err.message;
          return;
        }
        if (err.code === STREAM_MALFORMED) {
          this.status = "torn";
          this.message = err.message;
          return;
        }
      }
      const failure = classifyQueryFailure(err);
      if (failure.kind === "refused") {
        this.status = "refused";
        this.refusalCode = failure.code;
        this.message = failure.message;
      } else if (failure.kind === "rate_limited") {
        this.status = "rate_limited";
        this.message = failure.message;
        this.#startCooldown(failure.retryAfter ?? 12);
      } else {
        this.status = "error";
        this.message = failure.message;
      }
    } finally {
      this.#cancelling = false;
      if (this.#controller === controller) this.#controller = null;
    }
  }

  /** Cancel the active server query using `pid` from `meta`, then abort local reading. */
  async cancel(): Promise<void> {
    if (this.status === "cancelling") return;
    const pid = this.pid;
    if (pid === null) {
      this.#cancelling = true;
      this.#controller?.abort();
      this.status = "cancelled";
      return;
    }
    this.#cancelling = true;
    this.#cancelFailed = false;
    this.status = "cancelling";
    this.#cancelController?.abort();
    const cancelController = new AbortController();
    this.#cancelController = cancelController;
    try {
      const res = await cancelQuery(
        this.#client(),
        this.#connectionId(),
        { pid },
        cancelController.signal
      );
      if (cancelController.signal.aborted) return;
      this.message = res.message;
      this.status = "cancelled";
    } catch (err) {
      if (cancelController.signal.aborted) return;
      const failure = classifyQueryFailure(err);
      this.#cancelFailed = true;
      this.message = failure.message;
      this.status = "error";
    } finally {
      if (this.#cancelController === cancelController) this.#cancelController = null;
      this.#controller?.abort();
    }
  }
}
