import {
  classifyAiFailure,
  isApiError,
  readSse,
  STREAM_MALFORMED,
  STREAM_TORN,
  type AiFailure,
} from "#lib/api/index.ts";

// Unified SSE runner over `readSse(response, "ai", signal)` for sql, explain, task/stream, and
// chat/turn (Phase 7 D3, D18, D21). Never auto-reconnects; keeps partial output on torn/failed streams.

export type AiStreamStatus = "idle" | "streaming" | "done" | "stopped" | "torn" | "error";

const MAX_AI_STREAM_CHARS = 250_000;

export class AiStreamRunner {
  status = $state<AiStreamStatus>("idle");
  text = $state("");
  truncated = $state(false);
  failure = $state<AiFailure | null>(null);
  #controller: AbortController | null = null;

  get active(): boolean {
    return this.status === "streaming";
  }

  stop(): void {
    if (!this.#controller) return;
    this.#controller.abort();
    this.#controller = null;
    if (this.status === "streaming") this.status = "stopped";
  }

  reset(): void {
    this.stop();
    this.status = "idle";
    this.text = "";
    this.truncated = false;
    this.failure = null;
  }

  async run(
    open: (signal: AbortSignal) => Promise<Response>,
    options: { onComplete?: () => void; onRateLimit?: (seconds: number) => void } = {}
  ): Promise<boolean> {
    if (this.active) return false;
    this.#controller?.abort();
    const controller = new AbortController();
    this.#controller = controller;
    this.status = "streaming";
    this.text = "";
    this.truncated = false;
    this.failure = null;

    try {
      const response = await open(controller.signal);
      for await (const event of readSse(response, "ai", controller.signal)) {
        if (controller.signal.aborted || this.#controller !== controller) break;
        if (event.type === "chunk") {
          const remaining = MAX_AI_STREAM_CHARS - this.text.length;
          if (remaining > 0) {
            this.text +=
              event.text.length > remaining ? event.text.slice(0, remaining) : event.text;
            if (event.text.length > remaining) this.truncated = true;
          } else {
            this.truncated = true;
          }
        } else if (event.type === "done") {
          this.status = "done";
        }
      }
      if (this.#controller !== controller || controller.signal.aborted) return false;
      if (this.status === "streaming") this.status = "done";
      if (this.status === "done") options.onComplete?.();
      return this.status === "done";
    } catch (err) {
      if (this.#controller !== controller) return false;
      if (controller.signal.aborted) {
        this.status = "stopped";
        return false;
      }
      if (isApiError(err) && (err.code === STREAM_TORN || err.code === STREAM_MALFORMED)) {
        this.status = "torn";
        this.failure = classifyAiFailure(err);
        return false;
      }
      const classified = classifyAiFailure(err);
      this.status = "error";
      this.failure = classified;
      if (classified.kind === "rate_limited" && classified.retryAfter) {
        options.onRateLimit?.(classified.retryAfter);
      } else if (classified.kind === "quota_exhausted") {
        options.onComplete?.();
      }
      return false;
    } finally {
      if (this.#controller === controller) this.#controller = null;
    }
  }
}
