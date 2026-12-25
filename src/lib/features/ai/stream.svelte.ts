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

export class AiStreamRunner {
  status = $state<AiStreamStatus>("idle");
  text = $state("");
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
    this.failure = null;

    try {
      const response = await open(controller.signal);
      for await (const event of readSse(response, "ai", controller.signal)) {
        if (controller.signal.aborted) break;
        if (event.type === "chunk") {
          this.text += event.text;
        } else if (event.type === "done") {
          this.status = "done";
        }
      }
      if (this.status === "streaming") this.status = "done";
      options.onComplete?.();
      return this.status === "done";
    } catch (err) {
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
      }
      return false;
    } finally {
      if (this.#controller === controller) this.#controller = null;
    }
  }
}
