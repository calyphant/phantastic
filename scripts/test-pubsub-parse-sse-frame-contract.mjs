import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for PubSubApi#parseSseFrame: verifies it extracts
// only `data:` lines (ignoring SSE comments/heartbeats), discriminates the
// meta/chunk/done/error event shapes -- including the table-stream's
// alternate `{done:true}`/`{error:"..."}` shape without a `type` field --
// and falls back to treating an unrecognized object as a generic chunk
// rather than dropping it.

const method = matchMethodBlock(pubsubApi, /\n {2}parseSseFrame\(/);

assert.match(method, /frame: string\): ApiResult<PubSubSseEvent \| null>/, "parseSseFrame takes the raw frame text and returns an ApiResult<PubSubSseEvent | null>");

// Only lines starting with 'data:' are extracted; comment lines (heartbeats)
// are dropped.
assert.match(method, /\.filter\(\(line\) => line\.startsWith\("data:"\)\)/, "parseSseFrame filters to only data: lines, dropping SSE comments like heartbeats");
assert.match(method, /\.map\(\(line\) => line\.slice\(5\)\.trimStart\(\)\)/, "parseSseFrame strips the 'data:' prefix (5 chars) and leading whitespace from each line");
assert.match(method, /\.join\("\\n"\)/, "parseSseFrame rejoins multi-line data: payloads with newlines");

// An empty data payload (pure heartbeat frame) yields a null event, not an
// error -- callers must be able to distinguish "nothing happened" from
// "malformed".
assert.match(method, /if \(!data\) return success\(null, 200, "text\/event-stream"\);/, "parseSseFrame returns a null (not a failure) success result for an empty/heartbeat-only frame");

assert.match(method, /if \(!isRecord\(parsed\)\) return validationFailure\(\["SSE event data must be a JSON object"\]\);/, "parseSseFrame rejects a non-object JSON payload");

// Discrimination order and each variant's exact shape.
assert.match(method, /if \(parsed\.type === "chunk"\)\s*\n\s*return success\(\{ type: "chunk", data: parsed \}, 200, "text\/event-stream"\);/, "parseSseFrame wraps a { type: 'chunk' } payload as a chunk event carrying the full parsed object");
assert.match(method, /if \(parsed\.type === "done" \|\| parsed\.done === true\)/, "parseSseFrame recognizes both { type: 'done' } and the table-stream's { done: true } shape");
assert.match(method, /if \(parsed\.type === "error" \|\| typeof parsed\.error === "string"\)/, "parseSseFrame recognizes both { type: 'error' } and the table-stream's { error: '...' } shape");
assert.match(method, /error: String\(parsed\.error \?\? "Stream failed"\)/, "parseSseFrame falls back to a default error message when the error event has no error field");
assert.match(method, /status: typeof parsed\.status === "number" \? parsed\.status : undefined/, "parseSseFrame carries an optional numeric status through on error events (used by the AI explain stream)");
assert.match(method, /if \(parsed\.type === "meta" && typeof parsed\.pid === "number"\)\s*\n\s*return success\(\{ type: "meta", pid: parsed\.pid \}, 200, "text\/event-stream"\);/, "parseSseFrame recognizes { type: 'meta', pid } only when pid is actually a number");

// Unrecognized-but-well-formed objects fall back to a generic chunk rather
// than being dropped or treated as an error -- this is the last branch.
assert.match(method, /return success\(\{ type: "chunk", data: parsed \}, 200, "text\/event-stream"\);\s*\n\s*\} catch \{/, "parseSseFrame's final fallback treats an unrecognized object as a generic chunk (not a failure)");

assert.match(method, /\} catch \{\s*\n\s*return validationFailure\(\["SSE event data must be valid JSON"\]\);/, "parseSseFrame catches JSON.parse failures and returns a validation failure");

// Branch ordering: chunk -> done -> error -> meta -> fallback-chunk. Getting
// this wrong would let e.g. a done event with an extra numeric pid field get
// misclassified as meta.
const chunkIdx = method.search(/parsed\.type === "chunk"/);
const doneIdx = method.search(/parsed\.type === "done" \|\| parsed\.done === true/);
const errorIdx = method.search(/parsed\.type === "error" \|\| typeof parsed\.error === "string"/);
const metaIdx = method.search(/parsed\.type === "meta"/);
assert.ok(
  chunkIdx !== -1 && doneIdx !== -1 && errorIdx !== -1 && metaIdx !== -1 &&
    chunkIdx < doneIdx && doneIdx < errorIdx && errorIdx < metaIdx,
  "parseSseFrame checks chunk, then done, then error, then meta, in that fixed order"
);

assert.ok(
  packageJson.scripts["test:pubsub-parse-sse-frame"],
  "package.json registers test:pubsub-parse-sse-frame"
);
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-parse-sse-frame"),
  "test:pubsub runs test:pubsub-parse-sse-frame"
);

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function findMatchingParen(source, openParenIndex) {
  let depth = 0;
  for (let index = openParenIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(" || char === "{" || char === "[") depth += 1;
    if (char === ")" || char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  assert.fail("Unbalanced parens");
}

function readBalancedBlock(source, start, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Missing closing brace");
}
