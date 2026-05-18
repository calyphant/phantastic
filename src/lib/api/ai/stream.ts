import type { SseChunkEvent } from "../types";

interface ParsedSseFrame {
  data: string;
}

type SseRecord = Record<string, unknown>;

function normalizeLineEndings(input: string): string {
  return input.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

function parseFrame(rawFrame: string): ParsedSseFrame | null {
  const lines = rawFrame.split("\n");
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(":")) continue;
    if (line.startsWith("data:")) {
      dataLines.push(line.replace(/^data:\s?/, ""));
    }
  }

  if (dataLines.length === 0) return null;
  return { data: dataLines.join("\n") };
}

function isRecord(value: unknown): value is SseRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every(isRecord);
}

function normalizeErrorEvent(event: SseRecord): SseChunkEvent | null {
  if (event.type === "error" && typeof event.error === "string") {
    return { type: "error", error: event.error };
  }

  if (typeof event.error === "string") {
    return { type: "error", error: event.error };
  }

  return null;
}

function normalizeChunkEvent(event: SseRecord): SseChunkEvent | null {
  if (event.type !== "chunk") return null;

  const normalized: Extract<SseChunkEvent, { type: "chunk" }> = { type: "chunk" };
  if (typeof event.chunk === "number") normalized.chunk = event.chunk;
  if (isStringArray(event.columns)) normalized.columns = event.columns;
  if (isRecordArray(event.rows)) normalized.rows = event.rows;
  if (typeof event.count === "number") normalized.count = event.count;
  if (typeof event.text === "string") normalized.text = event.text;

  return normalized;
}

function normalizeLegacyRowsEvent(event: SseRecord): SseChunkEvent | null {
  if (
    typeof event.chunk === "number" &&
    isRecordArray(event.rows) &&
    typeof event.count === "number"
  ) {
    return {
      chunk: event.chunk,
      rows: event.rows,
      count: event.count,
    };
  }

  return null;
}

function normalizeParsedEvent(parsed: unknown): SseChunkEvent {
  if (!isRecord(parsed)) {
    return { type: "error", error: "Malformed SSE frame" };
  }

  if (parsed.type === "done" || parsed.done === true) {
    return { type: "done" };
  }

  if (parsed.type === "meta" && typeof parsed.pid === "number") {
    return { type: "meta", pid: parsed.pid };
  }

  return (
    normalizeErrorEvent(parsed) ??
    normalizeChunkEvent(parsed) ??
    normalizeLegacyRowsEvent(parsed) ?? { type: "error", error: "Unknown SSE event shape" }
  );
}

function parseEventData(data: string): SseChunkEvent {
  try {
    return normalizeParsedEvent(JSON.parse(data));
  } catch {
    return { type: "error", error: "Malformed SSE frame" };
  }
}

export async function* readSseStream(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<SseChunkEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { value, done } = await reader.read();

      if (done) {
        buffer += decoder.decode();
        const trailing = normalizeLineEndings(buffer);
        if (trailing.length > 0) {
          const frame = parseFrame(trailing);
          if (frame?.data) {
            yield parseEventData(frame.data);
          }
        }
        break;
      }

      buffer += decoder.decode(value, { stream: true });
      buffer = normalizeLineEndings(buffer);

      let boundary = buffer.indexOf("\n\n");
      while (boundary >= 0) {
        const rawFrame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);

        const frame = parseFrame(rawFrame);
        if (frame?.data) {
          yield parseEventData(frame.data);
        }

        boundary = buffer.indexOf("\n\n");
      }
    }
  } finally {
    reader.releaseLock();
  }
}
