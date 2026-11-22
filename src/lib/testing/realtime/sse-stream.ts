/** One event as the server writes it: a JSON object, normally with a `type`. */
export type SseEvent = Record<string, unknown>;

export interface SseOptions {
  /** Cut the written text into chunks of at most this many bytes, so lines straddle chunks. */
  split?: number;
  /** After this many events, write `error` (default `{"type": "error", ...}`) and end. */
  errorAfter?: number;
  /** The error event written by `errorAfter`. */
  error?: SseEvent;
  /** After this many events, write half of the next one and end, as a dropped connection does. */
  tearAfter?: number;
  /** Write a `: heartbeat` comment before every event. */
  heartbeat?: boolean;
  /** Write the 4 KB padding comment (`": "` and 4096 spaces) before the first event. */
  padding?: boolean;
}

const DEFAULT_ERROR: SseEvent = { type: "error", code: "stream_failed", error: "Stream failed" };

/** The text of a stream, as SSE Shared Conventions in `sse-pubsub-websocket.md` describes it. */
export function sseText(events: SseEvent[], options: SseOptions = {}): string {
  const { errorAfter, tearAfter, heartbeat = false, padding = false } = options;
  let text = padding ? `: ${" ".repeat(4096)}\n\n` : "";
  for (const [index, event] of events.entries()) {
    if (index === errorAfter) {
      return text + `data: ${JSON.stringify(options.error ?? DEFAULT_ERROR)}\n\n`;
    }
    const line = `data: ${JSON.stringify(event)}\n\n`;
    if (heartbeat) text += ": heartbeat\n\n";
    if (index === tearAfter) return text + line.slice(0, Math.ceil(line.length / 2));
    text += line;
  }
  if (errorAfter !== undefined && errorAfter >= events.length) {
    text += `data: ${JSON.stringify(options.error ?? DEFAULT_ERROR)}\n\n`;
  }
  return text;
}

/**
 * A 200 `text/event-stream` response whose body streams `sseText()` in chunks. It is a plain
 * `Response`, so an msw handler can return it and a stubbed `fetch` can resolve to it.
 */
export function sseResponse(events: SseEvent[], options: SseOptions = {}): Response {
  const bytes = new TextEncoder().encode(sseText(events, options));
  const size = Math.max(1, options.split ?? bytes.length);
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += size)
        controller.enqueue(bytes.slice(at, at + size));
      controller.close();
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream", "cache-control": "no-cache" },
  });
}
