import type { TableRow, TableStreamEvent } from "../types";

export async function* readTableSseStream(response: Response): AsyncGenerator<TableStreamEvent> {
  if (!response.body) {
    yield { error: "Table stream response did not include a readable body." };
    return;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      yield* drainFrames(buffer, (remaining) => (buffer = remaining));
    }
    buffer += decoder.decode();
    yield* drainFrames(`${buffer}\n\n`, (remaining) => (buffer = remaining));
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    yield { error: error instanceof Error ? error.message : "Table stream failed." };
  } finally {
    reader.releaseLock();
  }
}

function* drainFrames(
  input: string,
  setRemaining: (remaining: string) => void
): Generator<TableStreamEvent> {
  let buffer = input;
  let boundary = findBoundary(buffer);
  while (boundary !== -1) {
    const rawFrame = buffer.slice(0, boundary.index);
    buffer = buffer.slice(boundary.index + boundary.length);
    const event = parseFrame(rawFrame);
    if (event) yield event;
    boundary = findBoundary(buffer);
  }
  setRemaining(buffer);
}

function findBoundary(value: string): { index: number; length: number } | -1 {
  const lf = value.indexOf("\n\n");
  const crlf = value.indexOf("\r\n\r\n");
  if (lf === -1 && crlf === -1) return -1;
  if (lf === -1) return { index: crlf, length: 4 };
  if (crlf === -1) return { index: lf, length: 2 };
  return lf < crlf ? { index: lf, length: 2 } : { index: crlf, length: 4 };
}

function parseFrame(frame: string): TableStreamEvent | null {
  const data = frame
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as Partial<
      { chunk: number; rows: TableRow[]; count: number; done: true; error: string }
    >;
    if (parsed.done === true) return { done: true };
    if (typeof parsed.error === "string") return { error: parsed.error };
    if (
      typeof parsed.chunk === "number" &&
      Array.isArray(parsed.rows) &&
      typeof parsed.count === "number"
    ) {
      return { chunk: parsed.chunk, rows: parsed.rows, count: parsed.count };
    }
    return { error: "Unsupported table stream event." };
  } catch {
    return { error: "Malformed table stream event." };
  }
}
