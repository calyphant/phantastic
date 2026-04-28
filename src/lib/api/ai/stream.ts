import type { SseChunkEvent } from "../types";

export async function* readSseStream(
  stream: ReadableStream<Uint8Array>
): AsyncGenerator<SseChunkEvent> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    const events = buffer.split("\n\n");
    buffer = events.pop() ?? "";

    for (const chunk of events) {
      const line = chunk
        .split("\n")
        .map((x) => x.trim())
        .find((x) => x.startsWith("data:"));
      if (!line) continue;
      const raw = line.replace(/^data:\s?/, "");
      if (!raw) continue;
      yield JSON.parse(raw) as SseChunkEvent;
    }
  }
}
