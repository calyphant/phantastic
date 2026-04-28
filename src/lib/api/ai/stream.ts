import type { SseChunkEvent } from "../types";

interface ParsedSseFrame {
  data: string;
}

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

function normalizeParsedEvent(parsed: unknown): SseChunkEvent {
  if (typeof parsed !== "object" || parsed === null) {
    return { type: "error", error: "Malformed SSE frame" };
  }

  const event = parsed as Record<string, unknown>;

  if (event.type === "done" || event.done === true) {
    return { type: "done" };
  }

  if (event.type === "error" && typeof event.error === "string") {
    return { type: "error", error: event.error };
  }

  if (typeof event.error === "string") {
    return { type: "error", error: event.error };
  }

  if (event.type === "chunk") {
    return event as SseChunkEvent;
  }

  if (
    typeof event.chunk === "number" &&
    Array.isArray(event.rows) &&
    typeof event.count === "number"
  ) {
    return event as SseChunkEvent;
  }

  return { type: "error", error: "Unknown SSE event shape" };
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
