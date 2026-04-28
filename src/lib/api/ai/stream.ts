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

export async function* readSseStream(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<SseChunkEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();

    if (done) {
      const trailing = normalizeLineEndings(buffer).trim();
      if (trailing.length > 0) {
        const frame = parseFrame(trailing);
        if (frame?.data) {
          yield JSON.parse(frame.data) as SseChunkEvent;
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
        yield JSON.parse(frame.data) as SseChunkEvent;
      }

      boundary = buffer.indexOf("\n\n");
    }
  }
}
