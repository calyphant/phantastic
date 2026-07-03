import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#streamRows: verifies the route's current
// implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}streamRows\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#streamRows is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}streamRows\(/);

assert.match(method, /params:\s*TableStreamParams\s*=\s*\{\}/, "streamRows defaults params to an empty object");
assert.match(method, /Promise<Response>/, "streamRows returns a raw Response (SSE body), not a parsed ApiResult");
assert.match(method, /this\.raw\(/, "streamRows routes through the shared raw() fetch helper");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "streamRows builds its path via the shared tablePath() helper");
assert.match(method, /\/stream\$\{query\(params\)\}/, "streamRows appends /stream plus the serialized query string");

const rawHelper = matchMethodBlock(tablesApi, /private raw\(/);
assert.match(rawHelper, /Authorization.*Bearer/, "the shared raw() helper attaches a Bearer Authorization header when a token is available");
assert.match(rawHelper, /method:\s*"GET"/, "the shared raw() helper issues GET");
assert.match(rawHelper, /signal/, "the shared raw() helper forwards the caller's abort signal");

assert.ok(packageJson.scripts["test:tables-stream-rows"], "package.json registers test:tables-stream-rows");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-stream-rows"),
  "test:tables runs test:tables-stream-rows"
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
