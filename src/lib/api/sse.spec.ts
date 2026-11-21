import { describe, expect, it, vi } from "vitest";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";
import { ApiError } from "./errors";
import { readSse, STREAM_MALFORMED, STREAM_TORN, type SseMessage } from "./sse";

async function collect(response: Response, signal?: AbortSignal) {
  const seen: SseMessage[] = [];
  for await (const event of readSse(response, signal)) seen.push(event);
  return seen;
}

const rows = [
  { type: "meta", pid: 1 },
  { type: "chunk", rows: [[1, "a"]] },
  { type: "chunk", rows: [[2, "b"]] },
  { type: "done" },
];

/** A body that sends `text` and then stays open until it is cancelled. */
function openStream(text: string) {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(text));
    },
    cancel,
  });
  return { response: new Response(body, { status: 200 }), cancel };
}

describe("readSse", () => {
  it("reads events up to done, with no event for done", async () => {
    const seen = await collect(sseResponse(rows));
    expect(seen.map((event) => event.type)).toEqual(["meta", "chunk", "chunk"]);
    expect(seen[1].data).toEqual({ type: "chunk", rows: [[1, "a"]] });
  });

  it.each([1, 3, 7])("reads lines split across chunks of %i bytes", async (split) => {
    const seen = await collect(sseResponse(rows, { split }));
    expect(seen).toHaveLength(3);
  });

  it("skips the heartbeat and the padding comments", async () => {
    const seen = await collect(sseResponse(rows, { heartbeat: true, padding: true, split: 512 }));
    expect(seen.map((event) => event.type)).toEqual(["meta", "chunk", "chunk"]);
  });

  it("joins a multi-line data field and accepts CRLF", async () => {
    const text = 'data: {"type":\r\ndata: "chunk"}\r\n\r\ndata: {"type":"done"}\r\n\r\n';
    const seen = await collect(new Response(text, { status: 200 }));
    expect(seen).toEqual([{ type: "chunk", data: { type: "chunk" } }]);
  });

  it("throws an error event that arrives after the 200", async () => {
    const response = sseResponse(rows, {
      errorAfter: 2,
      error: { type: "error", code: "statement_timeout", error: "Timed out" },
    });
    const seen: string[] = [];
    const failure = (async () => {
      for await (const event of readSse(response)) seen.push(event.type);
    })();
    await expect(failure).rejects.toMatchObject({
      name: "ApiError",
      status: 200,
      code: "statement_timeout",
    });
    expect(seen).toEqual(["meta", "chunk"]);
  });

  it("fails a torn stream instead of finishing quietly", async () => {
    const failure = collect(sseResponse(rows, { tearAfter: 2 }));
    await expect(failure).rejects.toMatchObject({ status: 0, code: STREAM_TORN });
  });

  it("fails a stream that closes without done", async () => {
    const failure = collect(sseResponse(rows.slice(0, 2)));
    await expect(failure).rejects.toMatchObject({ code: STREAM_TORN });
  });

  it("fails a data line that is not JSON with its own error", async () => {
    const failure = collect(new Response("data: not json\n\n", { status: 200 }));
    await expect(failure).rejects.toBeInstanceOf(ApiError);
    await expect(collect(new Response("data: {}\n\n", { status: 200 }))).rejects.toMatchObject({
      code: STREAM_MALFORMED,
    });
  });

  it("cancels the reader when aborted mid-stream, while a read is pending", async () => {
    const { response, cancel } = openStream('data: {"type":"chunk"}\n\n');
    const controller = new AbortController();
    const seen: string[] = [];
    const reading = (async () => {
      for await (const event of readSse(response, controller.signal)) {
        seen.push(event.type);
        controller.abort();
      }
    })();
    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
    expect(seen).toEqual(["chunk"]);
    expect(cancel).toHaveBeenCalled();
    // The lock is released, so the body is free again.
    expect(response.body?.locked).toBe(false);
  });

  it("aborts at once while waiting on a silent stream", async () => {
    const { response, cancel } = openStream(": heartbeat\n\n");
    const controller = new AbortController();
    const reading = collect(response, controller.signal);
    await new Promise((resolve) => setTimeout(resolve, 10));
    controller.abort();
    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
    expect(cancel).toHaveBeenCalled();
  });

  it("frees the connection when the consumer stops early", async () => {
    const { response, cancel } = openStream('data: {"type":"chunk"}\n\n');
    for await (const _event of readSse(response)) break;
    expect(cancel).toHaveBeenCalled();
  });

  it("refuses an already aborted signal without reading", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(collect(sseResponse(rows), controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it("turns a refused request into the API's error", async () => {
    const response = new Response(JSON.stringify({ code: "PLAN_REQUIRED", detail: "Upgrade" }), {
      status: 403,
      headers: { "content-type": "application/json" },
    });
    await expect(collect(response)).rejects.toMatchObject({ status: 403, code: "PLAN_REQUIRED" });
  });
});
