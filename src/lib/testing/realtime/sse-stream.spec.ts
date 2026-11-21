import { describe, expect, it } from "vitest";
import { sseResponse, sseText } from "./sse-stream";

async function chunksOf(response: Response): Promise<string[]> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader();
  const chunks: string[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return chunks;
    chunks.push(value);
  }
}

const events = [{ type: "meta", pid: 1 }, { type: "chunk", rows: [[1]] }, { type: "done" }];

describe("sseResponse()", () => {
  it("writes each event as one data line, as a 200 event stream", async () => {
    const response = sseResponse(events);
    expect([response.status, response.headers.get("content-type")]).toEqual([
      200,
      "text/event-stream",
    ]);
    expect((await chunksOf(response)).join("")).toBe(
      'data: {"type":"meta","pid":1}\n\ndata: {"type":"chunk","rows":[[1]]}\n\ndata: {"type":"done"}\n\n'
    );
  });

  it("splits lines across chunks", async () => {
    const chunks = await chunksOf(sseResponse(events, { split: 7 }));
    expect(chunks.length).toBeGreaterThan(events.length);
    expect(chunks.every((chunk) => chunk.length <= 7)).toBe(true);
    expect(chunks.join("")).toBe(sseText(events));
  });

  it("sends an error event after 200 in place of the rest", async () => {
    const text = (await chunksOf(sseResponse(events, { errorAfter: 1 }))).join("");
    expect(text).toBe(
      'data: {"type":"meta","pid":1}\n\ndata: {"type":"error","code":"stream_failed","error":"Stream failed"}\n\n'
    );
  });

  it("ends mid-event when torn", async () => {
    const text = (await chunksOf(sseResponse(events, { tearAfter: 1 }))).join("");
    expect(text.startsWith('data: {"type":"meta","pid":1}\n\ndata: {"type"')).toBe(true);
    expect(text.endsWith("\n\n")).toBe(false);
    expect(text).not.toContain('"done"');
  });

  it("adds heartbeat comments and the 4 KB padding comment", async () => {
    const text = (await chunksOf(sseResponse(events, { heartbeat: true, padding: true }))).join("");
    expect(text.startsWith(`: ${" ".repeat(4096)}\n\n: heartbeat\n\ndata: `)).toBe(true);
    expect(text.match(/: heartbeat\n\n/g)).toHaveLength(events.length);
  });
});
