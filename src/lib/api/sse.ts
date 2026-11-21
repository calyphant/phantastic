import { ApiError, toApiError } from "./errors";

/** A stream ended without `done` or `error`: the connection dropped mid-way. */
export const STREAM_TORN = "stream_torn";
/** A `data:` field that is not a JSON object with a string `type`. */
export const STREAM_MALFORMED = "stream_malformed";

/**
 * One event. `data` is the whole parsed object, `type` included. `openapi.json` does not publish
 * the stream event schemas (backend question 31), so each area narrows `data` itself.
 */
export interface SseMessage {
  type: string;
  data: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The stream was aborted.", "AbortError");
}

function parseEvent(text: string): SseMessage {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    parsed = undefined;
  }
  if (!isRecord(parsed) || typeof parsed.type !== "string") {
    throw new ApiError({ status: 200, code: STREAM_MALFORMED, message: "Malformed stream event" });
  }
  return { type: parsed.type, data: parsed };
}

/**
 * The events of a `text/event-stream` response, as `sse-pubsub-websocket.md` (SSE Shared
 * Conventions) writes them. Comment lines (the heartbeat, the 4 KB padding) are skipped.
 *
 * - `done` ends the iteration.
 * - `error` after the 200 is thrown as an `ApiError` (status 200, the event's `code`).
 * - A stream that ends without either is thrown as `STREAM_TORN` (status 0), never as a quiet
 *   finish.
 * - Aborting `signal` cancels the reader at once, even mid-read, and throws the abort (C15).
 *
 * It never reconnects: a broken stream is shown as broken, with Retry.
 */
export async function* readSse(
  response: Response,
  signal?: AbortSignal
): AsyncGenerator<SseMessage, void, undefined> {
  if (!response.ok) {
    throw toApiError(await response.json().catch(() => null), response);
  }
  if (!response.body) throw new ApiError({ status: 0, code: STREAM_TORN });
  signal?.throwIfAborted();

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  // Cancelling the reader settles a pending `read()`, which is what makes abort immediate.
  const onAbort = () => void reader.cancel(abortError(signal!)).catch(() => {});
  signal?.addEventListener("abort", onAbort, { once: true });

  let buffer = "";
  let data: string[] = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (signal?.aborted) throw abortError(signal);
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let end: number;
      while ((end = buffer.search(/\r\n|\r|\n/)) !== -1) {
        const line = buffer.slice(0, end);
        buffer = buffer.slice(end + (buffer.startsWith("\r\n", end) ? 2 : 1));

        if (line === "") {
          // A blank line dispatches the event (multi-line `data:` fields are joined by "\n").
          if (data.length === 0) continue;
          const event = parseEvent(data.join("\n"));
          data = [];
          if (event.type === "done") return;
          if (event.type === "error") {
            const body = event.data as Record<string, unknown>;
            throw new ApiError({
              status: 200,
              code: typeof body.code === "string" ? body.code : "stream_error",
              message: typeof body.error === "string" ? body.error : undefined,
              detail: body,
            });
          }
          yield event;
          continue;
        }
        if (line.startsWith(":")) continue;
        const colon = line.indexOf(":");
        const field = colon === -1 ? line : line.slice(0, colon);
        if (field !== "data") continue;
        const rest = colon === -1 ? "" : line.slice(colon + 1);
        data.push(rest.startsWith(" ") ? rest.slice(1) : rest);
      }
    }
    // Status 0, like a lost request: the connection dropped, and a read may pass on Retry.
    throw new ApiError({ status: 0, code: STREAM_TORN, message: "The stream ended early" });
  } finally {
    signal?.removeEventListener("abort", onAbort);
    // Leaving early (done, error, a consumer `break`, abort) must free the connection.
    // Cancelling a stream that already ended is harmless.
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
