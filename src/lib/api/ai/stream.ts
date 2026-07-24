import type { AiChatEnvelope, AiStreamEvent } from "../types";

export async function* readAiSseStream(response: Response): AsyncGenerator<AiStreamEvent> {
  if (!response.body) {
    yield { type: "error", error: "AI stream response did not include a readable body." };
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
    yield { type: "error", error: error instanceof Error ? error.message : "AI stream failed." };
  } finally {
    reader.releaseLock();
  }
}

function* drainFrames(
  input: string,
  setRemaining: (remaining: string) => void
): Generator<AiStreamEvent> {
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

function parseFrame(frame: string): AiStreamEvent | null {
  const data = frame
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data:"))
    .map((line) => line.slice(5).trimStart())
    .join("\n");
  if (!data) return null;
  try {
    const parsed = JSON.parse(data) as Partial<AiStreamEvent> & {
      // Chat turn streams inline the envelope fields on the frame itself.
      suggested_actions?: AiChatEnvelope["suggested_actions"];
      confidence?: AiChatEnvelope["confidence"];
      warnings?: AiChatEnvelope["warnings"];
      safety?: AiChatEnvelope["safety"];
    };
    if (parsed.type === "chunk" && typeof parsed.text === "string")
      return { type: "chunk", text: parsed.text };
    if (parsed.type === "envelope")
      return {
        type: "envelope",
        envelope: {
          suggested_actions: parsed.suggested_actions ?? [],
          confidence: parsed.confidence ?? { level: "low", reason: "" },
          warnings: parsed.warnings ?? [],
          safety: parsed.safety ?? { destructive_possible: false, execution_performed: false },
        },
      };
    if (parsed.type === "done") return { type: "done" };
    if (parsed.type === "error" && typeof parsed.error === "string") {
      return typeof parsed.status === "number"
        ? { type: "error", error: parsed.error, status: parsed.status }
        : { type: "error", error: parsed.error };
    }
    return { type: "error", error: "Unsupported AI stream event." };
  } catch {
    return { type: "error", error: "Malformed AI stream event." };
  }
}
