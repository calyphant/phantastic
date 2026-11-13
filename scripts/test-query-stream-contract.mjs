import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#streamEvents: verifies the SQL is
// validated before any network call, the SSE request bypasses the shared
// ApiClient (raw fetch, since it needs a streaming ReadableStream body), and
// non-200/no-body responses are turned into a well-formed failure --
// independent of query.md.

const method = matchMethodBlock(queryApi, /\n {2}async streamEvents\(/);
assert.match(method, /validateSqlRequest\(body\.sql, MAX_SQL_LENGTH\)/, "streamEvents validates body.sql against MAX_SQL_LENGTH before sending");
assert.match(method, /return validationStreamFailure\(validation\.errors\)/, "streamEvents short-circuits with validationStreamFailure() on invalid input");
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/stream`/, "streamEvents builds its URL from QUERY_BASE plus the connection id plus /stream");
assert.match(method, /method:\s*"POST"/, "streamEvents issues POST");
assert.match(method, /this\.client\.url\(/, "streamEvents resolves the URL through the shared client's url() helper");

// The validation short-circuit must come before the raw fetch call.
const validationIndex = method.search(/return validationStreamFailure/);
const fetchIndex = method.search(/await fetch\(/);
assert.ok(validationIndex !== -1 && fetchIndex !== -1 && validationIndex < fetchIndex, "streamEvents validates before issuing the raw fetch");

// Auth header is set conditionally from an explicit token or the client's
// ambient token -- never silently omitted when one is available.
assert.match(method, /options\.token\s*\?\?\s*this\.client\.accessToken\(\)/, "streamEvents resolves the token from the explicit option or the client's ambient token");
assert.match(method, /headers\.set\("Authorization", `Bearer \$\{token\}`\)/, "streamEvents sets the Authorization header when a token is available");

// Non-200 or missing body must produce a failure result, not attempt to parse
// a stream out of an error response.
assert.match(method, /response\.status !== 200 \|\| !response\.body/, "streamEvents treats a non-200 status or a missing body as a failure, not a stream to parse");
assert.match(method, /ok:\s*false/, "streamEvents' failure branch returns ok: false");

// Success path must hand back an async-iterable stream produced by the
// shared SSE parser, not the raw response body.
assert.match(method, /ok:\s*true,\s*stream:\s*parseQueryEventStream\(response\.body\)/, "streamEvents' success branch wraps response.body in parseQueryEventStream()");

// parseQueryEventStream must decode chunked SSE frames (separated by a blank
// line) and flush any trailing buffered frame after the reader signals done,
// or a partial/undelimited final event would be silently dropped.
const parser = matchMethodBlock(queryApi, /async function\* parseQueryEventStream\(/);
assert.match(parser, /buffer\.split\("\\n\\n"\)/, "parseQueryEventStream splits buffered SSE text on blank-line frame boundaries");
assert.match(parser, /reader\.releaseLock\(\)/, "parseQueryEventStream releases the reader lock in a finally block");

// parseSseEvent must extract only `data:` lines (ignoring SSE comments like
// heartbeats) and reject anything that doesn't parse into a recognized event
// shape.
const sseEventParser = matchMethodBlock(queryApi, /function parseSseEvent\(/);
assert.match(sseEventParser, /line\.startsWith\("data:"\)/, "parseSseEvent extracts only data: lines, ignoring SSE comments/heartbeats");
assert.match(sseEventParser, /isQueryStreamEvent\(parsed\)\s*\?\s*parsed\s*:\s*null/, "parseSseEvent returns null for a payload that isn't a recognized QueryStreamEvent");

// isQueryStreamEvent must discriminate on `type` and validate each variant's
// required fields, not just check that `type` is one of the four strings.
const typeGuard = matchMethodBlock(queryApi, /function isQueryStreamEvent\(/);
assert.match(typeGuard, /value\.type === "meta"\)\s*return typeof value\.pid === "number"/, "isQueryStreamEvent validates meta.pid is a number");
assert.match(typeGuard, /value\.type === "error"\)\s*return typeof value\.error === "string"/, "isQueryStreamEvent validates error.error is a string");
assert.match(typeGuard, /typeof value\.chunk === "number"/, "isQueryStreamEvent validates chunk.chunk is a number");
assert.match(typeGuard, /Array\.isArray\(value\.columns\)/, "isQueryStreamEvent validates chunk.columns is an array");
assert.match(typeGuard, /Array\.isArray\(value\.rows\)/, "isQueryStreamEvent validates chunk.rows is an array");
assert.match(typeGuard, /typeof value\.count === "number"/, "isQueryStreamEvent validates chunk.count is a number");

assert.ok(packageJson.scripts["test:query-stream"], "package.json registers test:query-stream");
assert.ok(packageJson.scripts["test:query"], "package.json includes aggregate test:query script");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-stream"),
  "test:query runs test:query-stream"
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
