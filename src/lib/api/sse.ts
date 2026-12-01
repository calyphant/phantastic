import type * as z from "zod";
import { ApiError, toApiError } from "./errors";
import { zAiStreamEvent, zQueryStreamEvent, zTableStreamEvent } from "./generated/zod.gen";

/** A stream ended without `done` or `error`: the connection dropped mid-way. */
export const STREAM_TORN = "stream_torn";
/** A `data:` field that is not JSON, or a known event that does not match its schema. */
export const STREAM_MALFORMED = "stream_malformed";
/** An `error` event after the 200. The events carry no code; the message is the server's. */
export const STREAM_ERROR = "stream_error";

/**
 * The event union of each stream, as `openapi.json` publishes it (`x-sse-item-schema`,
 * sse-pubsub-websocket.md "Event Schemas"). Nothing here is hand-written (C2).
 */
const STREAMS = {
  query: zQueryStreamEvent,
  table: zTableStreamEvent,
  ai: zAiStreamEvent,
} as const;

export type SseStream = keyof typeof STREAMS;
/** Every event a stream can send. */
export type SseEvent<S extends SseStream> = z.infer<(typeof STREAMS)[S]>;
/** What the reader yields: every event but `error`, which it throws. `done` comes last. */
export type SseMessage<S extends SseStream> = Exclude<SseEvent<S>, { type: "error" }>;

/** The `type`s each union knows; an event of any other type is from a newer server, and skipped. */
const KNOWN: { [S in SseStream]: ReadonlySet<string> } = {
  query: new Set(zQueryStreamEvent.options.map((option) => option.shape.type.value)),
  table: new Set(zTableStreamEvent.options.map((option) => option.shape.type.value)),
  ai: new Set(zAiStreamEvent.options.map((option) => option.shape.type.value)),
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const malformed = () =>
  new ApiError({ status: 200, code: STREAM_MALFORMED, message: "Malformed stream event" });

function abortError(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("The stream was aborted.", "AbortError");
}

/** One `data:` field: `null` for an event of a type this stream does not know. */
function parseEvent<S extends SseStream>(stream: S, text: string): SseEvent<S> | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw malformed();
  }
  if (!isRecord(parsed) || typeof parsed.type !== "string") throw malformed();
  if (!KNOWN[stream].has(parsed.type)) return null;
  const result = STREAMS[stream].safeParse(parsed);
  if (!result.success) throw malformed();
  return result.data as SseEvent<S>;
}

/**
 * The events of a `text/event-stream` response, as `sse-pubsub-websocket.md` (SSE Shared
 * Conventions) writes them, each checked against the stream's published union. Comment lines
 * (the heartbeat, the 4 KB padding) are skipped.
 *
 * - `done` is yielded last and ends the iteration, so a caller can read its fields (the table
 *   stream's `truncated`).
 * - `error` after the 200 is thrown as an `ApiError` (status 200, `STREAM_ERROR`, the server's
 *   message, and the event as `detail`).
 * - An event of an unknown `type` is skipped; a known one that does not match is `STREAM_MALFORMED`.
 * - A stream that ends without either is thrown as `STREAM_TORN` (status 0), never as a quiet
 *   finish.
 * - Aborting `signal` cancels the reader at once, even mid-read, and throws the abort (C15).
 *
 * It never reconnects: a broken stream is shown as broken, with Retry.
 */
export async function* readSse<S extends SseStream>(
  response: Response,
  stream: S,
  signal?: AbortSignal
): AsyncGenerator<SseMessage<S>, void, undefined> {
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
          const event = parseEvent(stream, data.join("\n"));
          data = [];
          if (event === null) continue;
          if (event.type === "error") {
            throw new ApiError({
              status: 200,
              code: STREAM_ERROR,
              message: "error" in event ? event.error : undefined,
              detail: event,
            });
          }
          yield event as SseMessage<S>;
          if (event.type === "done") return;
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
