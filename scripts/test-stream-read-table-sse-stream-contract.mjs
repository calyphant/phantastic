import assert from "node:assert/strict";
import { readTableSseStream } from "../src/lib/api/engine/stream.ts";
import { readFileSync } from "node:fs";

const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Behavioral correctness contract for readTableSseStream(): drives the
// generator against real (fake) Response bodies to verify it actually
// decodes SSE frames correctly, not just that the source text contains the
// right tokens. Independent of src/docs/api/sse-pubsub-websocket.md, which
// is fragile and not the source of truth.

function responseFromChunks(chunks) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(stream);
}

async function collect(response) {
  const events = [];
  for await (const event of readTableSseStream(response)) events.push(event);
  return events;
}

// 1. A response with no body yields a single error event and stops.
{
  const response = new Response(null);
  const events = await collect(response);
  assert.deepEqual(events, [{ error: "Table stream response did not include a readable body." }], "a response with no body yields exactly one error event");
}

// 2. A single well-formed chunk event, terminated by a blank line, decodes
// to the exact chunk shape (chunk/rows/count), no more and no less.
{
  const response = responseFromChunks([
    'data: {"chunk":0,"rows":[{"id":1,"name":"Alice"}],"count":1}\n\n',
  ]);
  const events = await collect(response);
  assert.deepEqual(events, [{ chunk: 0, rows: [{ id: 1, name: "Alice" }], count: 1 }], "a well-formed chunk frame decodes to {chunk, rows, count}");
}

// 3. Multiple frames arriving across separate reader.read() calls (network
// chunking) are still parsed as distinct events -- this is the whole reason
// the module buffers instead of parsing each read() in isolation.
{
  const response = responseFromChunks([
    'data: {"chunk":0,"rows":[],"count":0}\n\n',
    'data: {"chunk":1,"rows":[],"count":0}\n\ndata: {"done":true}\n\n',
  ]);
  const events = await collect(response);
  assert.deepEqual(
    events,
    [{ chunk: 0, rows: [], count: 0 }, { chunk: 1, rows: [], count: 0 }, { done: true }],
    "frames split across multiple network reads are each parsed exactly once, in order"
  );
}

// 4. A frame split mid-JSON across two network reads is buffered and only
// parsed once the blank-line terminator arrives -- proves the module
// doesn't eagerly (and incorrectly) parse partial JSON.
{
  const response = responseFromChunks([
    'data: {"chunk":0,"rows":[{"id"',
    ':1}],"count":1}\n\n',
  ]);
  const events = await collect(response);
  assert.deepEqual(events, [{ chunk: 0, rows: [{ id: 1 }], count: 1 }], "a frame whose JSON is split mid-value across reads is buffered and parsed as one event");
}

// 5. The table-stream's alternate done shape -- {"done": true} with no
// `type` field -- is recognized (this is the doc-independent behavior the
// whole module exists to handle; tables.md documents it, but the assertion
// here is about the parser's actual behavior).
{
  const response = responseFromChunks(['data: {"done":true}\n\n']);
  const events = await collect(response);
  assert.deepEqual(events, [{ done: true }], "a bare {done:true} frame decodes to a done event");
}

// 6. The table-stream's alternate error shape -- {"error": "..."} with no
// `type` field -- is recognized and the message is preserved verbatim.
{
  const response = responseFromChunks(['data: {"error":"row limit exceeded"}\n\n']);
  const events = await collect(response);
  assert.deepEqual(events, [{ error: "row limit exceeded" }], "a bare {error:'...'} frame decodes to an error event carrying the original message");
}

// 7. SSE comment lines (heartbeats) are ignored -- they never produce an
// event of their own, and don't corrupt the following data frame.
{
  const response = responseFromChunks([
    ': heartbeat\n\n',
    'data: {"chunk":0,"rows":[],"count":0}\n\n',
  ]);
  const events = await collect(response);
  assert.deepEqual(events, [{ chunk: 0, rows: [], count: 0 }], "a heartbeat comment frame produces no event and doesn't affect the next frame");
}

// 8. CRLF-terminated frames (\r\n\r\n) are recognized as a frame boundary,
// not just \n\n -- some proxies rewrite line endings.
{
  const response = responseFromChunks(['data: {"chunk":0,"rows":[],"count":0}\r\n\r\n']);
  const events = await collect(response);
  assert.deepEqual(events, [{ chunk: 0, rows: [], count: 0 }], "a CRLF-terminated frame is recognized as a complete frame");
}

// 9. Malformed JSON in a data: payload yields an error event rather than
// throwing out of the generator (which would kill the whole stream
// consumer on one bad frame).
{
  const response = responseFromChunks(['data: {not valid json\n\n']);
  const events = await collect(response);
  assert.deepEqual(events, [{ error: "Malformed table stream event." }], "malformed JSON in a data: payload yields an error event, not a thrown exception");
}

// 10. A well-formed JSON object that matches none of the recognized shapes
// (no chunk/rows/count, no done, no error) yields the "unsupported" error
// rather than being silently dropped or mis-parsed as a chunk with
// undefined fields.
{
  const response = responseFromChunks(['data: {"unexpected":"shape"}\n\n']);
  const events = await collect(response);
  assert.deepEqual(events, [{ error: "Unsupported table stream event." }], "a well-formed but unrecognized object yields an 'unsupported' error event");
}

// 11. A trailing frame with no final blank-line terminator (stream closes
// mid-frame) is still flushed and parsed -- proves the post-loop flush
// (`buffer += decoder.decode(); yield* drainFrames(`${buffer}\n\n`, ...)`)
// actually recovers the last event instead of silently dropping it.
{
  const response = responseFromChunks(['data: {"chunk":0,"rows":[],"count":0}']);
  const events = await collect(response);
  assert.deepEqual(events, [{ chunk: 0, rows: [], count: 0 }], "a final frame with no trailing blank line is still flushed and parsed after the stream ends");
}

// 12. An AbortError thrown while reading is swallowed silently (the
// generator just ends) rather than surfaced as an error event -- an
// intentional client-initiated cancel shouldn't look like a stream failure.
{
  const stream = new ReadableStream({
    start(controller) {
      controller.error(new DOMException("The operation was aborted.", "AbortError"));
    },
  });
  const events = await collect(new Response(stream));
  assert.deepEqual(events, [], "an AbortError during read yields no events (the generator ends silently, not as a failure)");
}

// 13. A non-abort error thrown while reading surfaces as a single error
// event carrying the underlying error's message.
{
  const stream = new ReadableStream({
    start(controller) {
      controller.error(new Error("network reset"));
    },
  });
  const events = await collect(new Response(stream));
  assert.deepEqual(events, [{ error: "network reset" }], "a non-abort read error surfaces as an error event carrying the underlying message");
}

assert.ok(
  packageJson.scripts["test:stream-read-table-sse-stream"],
  "package.json registers test:stream-read-table-sse-stream"
);
assert.ok(packageJson.scripts["test:pubsub"], "package.json includes aggregate test:pubsub script");
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:stream-read-table-sse-stream"),
  "test:pubsub runs test:stream-read-table-sse-stream"
);

console.log("All readTableSseStream behavioral assertions passed.");
