/**
 * src/lib/utils/sse.ts
 *
 * Shared Server-Sent Events stream consumer.
 *
 * All SSE-producing endpoints in Calyphant (query stream, AI generate/explain,
 * table row stream) share the same wire format:
 *
 *   data: {"type":"chunk",...}\n\n
 *   data: {"type":"done"}\n\n
 *   data: {"type":"error","error":"..."}\n\n
 *   : heartbeat\n\n    ← ignored keep-alive lines
 *
 * This utility handles the stream reading loop, line splitting, heartbeat
 * filtering, JSON parsing, and error propagation so individual callers don't
 * re-implement it.
 *
 * ── Usage ─────────────────────────────────────────────────────────────────────
 *
 *   import { parseSSEStream } from '$lib/utils/sse';
 *
 *   const response = await query.streamQuery(connectionId, { sql }, { token });
 *   if (!response.ok || !response.body) return;
 *
 *   const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
 *   await parseSSEStream(reader, {
 *     onChunk: (frame) => {
 *       if (frame.type === 'chunk') appendRows(frame.rows);
 *       if (frame.type === 'meta')  savePid(frame.pid);
 *     },
 *     onDone: () => setDone(),
 *     onError: (msg) => showError(msg),
 *   });
 *
 * ── Cancellation ─────────────────────────────────────────────────────────────
 * Hold a reference to `reader` and call `reader.cancel()` to abort mid-stream.
 * parseSSEStream() will reject with an AbortError — catch it or let it fall
 * through (the finally block always cleans up the reader).
 *
 * ── Table stream vs Query stream ─────────────────────────────────────────────
 * Table stream frames use { chunk, rows, count, done, error } shape.
 * Query stream frames use { type: "meta|chunk|done|error", ... } shape.
 * Both flow through the same parseSSEStream() — the frame shape is opaque here.
 * The onChunk callback receives the parsed JSON object; callers narrow the type.
 */

type SSECallbacks = {
  /** Called for every successfully parsed JSON frame that isn't done/error. */
  onChunk: (frame: Record<string, unknown>) => void;
  /** Called when the stream ends cleanly (done frame or stream closed). */
  onDone: () => void;
  /** Called when an error frame arrives or the stream fails. */
  onError: (message: string) => void;
};

/**
 * Consume a decoded text ReadableStream reader as SSE.
 *
 * Resolves when the stream is done (via done frame or natural close).
 * Rejects if reader.cancel() is called mid-stream (AbortError).
 *
 * @param reader  Result of response.body.pipeThrough(new TextDecoderStream()).getReader()
 * @param cbs     onChunk / onDone / onError handlers
 */
export async function parseSSEStream(
  reader: ReadableStreamDefaultReader<string>,
  cbs: SSECallbacks
): Promise<void> {
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();

      if (done) {
        // Stream closed by server without an explicit done frame
        cbs.onDone();
        break;
      }

      buffer += value;

      // SSE frames are separated by double newlines (\n\n or \r\n\r\n).
      // Split on \n\n and keep the last incomplete chunk in buffer.
      const parts = buffer.split(/\n\n|\r\n\r\n/);
      buffer = parts.pop() ?? "";

      for (const part of parts) {
        processFrame(part.trim(), cbs);
      }
    }
  } finally {
    reader.releaseLock();
  }
}

/**
 * Process a single SSE frame (content between \n\n separators).
 * Handles multi-line data fields and ignores comment lines (": heartbeat").
 */
function processFrame(frame: string, cbs: SSECallbacks): void {
  if (!frame) return;

  // Collect all `data: ...` lines — SSE allows multi-line data fields.
  const dataLines: string[] = [];

  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith("data:")) {
      dataLines.push(line.slice(5).trim());
    }
    // Ignore `event:`, `id:`, `retry:`, and comment lines (`: ...`).
  }

  if (dataLines.length === 0) return;

  const raw = dataLines.join("");
  if (!raw) return;

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    // Malformed JSON frame — skip silently. This can happen with heartbeat-only frames
    // that sneak through without a data: prefix.
    return;
  }

  // ── Standard type-discriminated frames (query stream, AI stream) ──────────
  if (parsed.type === "done") {
    cbs.onDone();
    return;
  }

  if (parsed.type === "error") {
    cbs.onError(typeof parsed.error === "string" ? parsed.error : "Stream error");
    return;
  }

  // ── Table stream shape (no `type` discriminator, uses `done`/`error` keys) ─
  if (parsed.done === true) {
    cbs.onDone();
    return;
  }

  if (typeof parsed.error === "string" && !("type" in parsed)) {
    cbs.onError(parsed.error);
    return;
  }

  // Any other frame is a data chunk — pass it to the caller to narrow.
  cbs.onChunk(parsed);
}

/**
 * Convenience wrapper: read a full SSE stream into an array of chunks.
 * Rejects if an error frame arrives.
 *
 * Useful in tests or when you need all frames at once (small streams only —
 * for large streams, use parseSSEStream directly to avoid buffering all rows).
 */
export async function collectSSEFrames(
  reader: ReadableStreamDefaultReader<string>
): Promise<Record<string, unknown>[]> {
  const frames: Record<string, unknown>[] = [];

  await parseSSEStream(reader, {
    onChunk: (frame) => frames.push(frame),
    onDone: () => {},
    onError: (msg) => { throw new Error(msg); },
  });

  return frames;
}