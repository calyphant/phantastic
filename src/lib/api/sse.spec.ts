import { describe, expect, it, vi } from "vitest";
import { sseResponse } from "#lib/testing/realtime/sse-stream.ts";
import { ApiError } from "./errors";
import { readSse, STREAM_ERROR, STREAM_MALFORMED, STREAM_TORN, type SseMessage } from "./sse";

async function collect(response: Response, signal?: AbortSignal) {
  const seen: SseMessage<"query">[] = [];
  for await (const event of readSse(response, "query", signal)) seen.push(event);
  return seen;
}

const chunk = (n: number) => ({
  type: "chunk",
  chunk: n,
  columns: ["id"],
  rows: [{ id: n }],
  count: 1,
});

const rows = [{ type: "meta", pid: 1 }, chunk(0), chunk(1), { type: "done" }];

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
  it("reads typed events up to done, and yields done last", async () => {
    const seen = await collect(sseResponse(rows));
    expect(seen.map((event) => event.type)).toEqual(["meta", "chunk", "chunk", "done"]);
    expect(seen[1]).toEqual(chunk(0));
  });

  it("yields the table stream's done with truncated, and with its legacy keys", async () => {
    const table = [
      { type: "chunk", chunk: 0, rows: [{ id: 1 }], count: 1 },
      { type: "done", done: true, truncated: true },
    ];
    const seen: SseMessage<"table">[] = [];
    for await (const event of readSse(sseResponse(table), "table")) seen.push(event);
    const last = seen.at(-1);
    expect(last?.type === "done" && last.truncated).toBe(true);
  });

  it("skips an event of a type the stream does not know", async () => {
    const seen = await collect(sseResponse([{ type: "progress", at: 1 }, ...rows]));
    expect(seen.map((event) => event.type)).toEqual(["meta", "chunk", "chunk", "done"]);
  });

  it("fails a known event that does not match its schema", async () => {
    const failure = collect(sseResponse([{ type: "meta", pid: "one" }, { type: "done" }]));
    await expect(failure).rejects.toMatchObject({ code: STREAM_MALFORMED });
  });

  it.each([1, 3, 7])("reads lines split across chunks of %i bytes", async (split) => {
    const seen = await collect(sseResponse(rows, { split }));
    expect(seen).toHaveLength(4);
  });

  it("skips the heartbeat and the padding comments", async () => {
    const seen = await collect(sseResponse(rows, { heartbeat: true, padding: true, split: 512 }));
    expect(seen.map((event) => event.type)).toEqual(["meta", "chunk", "chunk", "done"]);
  });

  it("joins a multi-line data field and accepts CRLF", async () => {
    const text = 'data: {"type":\r\ndata: "meta", "pid": 3}\r\n\r\ndata: {"type":"done"}\r\n\r\n';
    const seen = await collect(new Response(text, { status: 200 }));
    expect(seen).toEqual([{ type: "meta", pid: 3 }, { type: "done" }]);
  });

  it("throws an error event that arrives after the 200", async () => {
    const response = sseResponse(rows, {
      errorAfter: 2,
      error: { type: "error", error: "Timed out" },
    });
    const seen: string[] = [];
    const failure = (async () => {
      for await (const event of readSse(response, "query")) seen.push(event.type);
    })();
    await expect(failure).rejects.toMatchObject({
      name: "ApiError",
      status: 200,
      code: STREAM_ERROR,
      message: "Timed out",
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
    const { response, cancel } = openStream('data: {"type":"meta","pid":1}\n\n');
    const controller = new AbortController();
    const seen: string[] = [];
    const reading = (async () => {
      for await (const event of readSse(response, "query", controller.signal)) {
        seen.push(event.type);
        controller.abort();
      }
    })();
    await expect(reading).rejects.toMatchObject({ name: "AbortError" });
    expect(seen).toEqual(["meta"]);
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
    const { response, cancel } = openStream('data: {"type":"meta","pid":1}\n\n');
    for await (const _event of readSse(response, "query")) break;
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
