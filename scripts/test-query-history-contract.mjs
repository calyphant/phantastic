import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#history and #clearHistory: verifies GET
// history serializes params as a query string via the shared query() helper
// (dropping undefined/null/empty values rather than sending them literally),
// and DELETE history expects a 204 -- independent of query.md.

const historyMethod = matchMethodBlock(queryApi, /\n {2}history\(/);
assert.match(historyMethod, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/history\$\{query\(params/, "history builds its URL from QUERY_BASE plus the connection id plus /history plus the serialized query string");
assert.match(historyMethod, /token,\s*auth:\s*true,\s*signal/, "history forwards token/auth/signal to the shared client");
assert.doesNotMatch(historyMethod, /method:/, "history defaults to GET (no explicit method override)");

// query() must drop undefined/null/empty-string values, or a caller passing
// `offset: undefined` would send a literal "undefined" query param.
const queryHelper = matchMethodBlock(queryApi, /function query\(/);
assert.match(queryHelper, /value !== undefined && value !== null && value !== ""/, "query() filters out undefined/null/empty-string param values");
assert.match(queryHelper, /new URLSearchParams\(\)/, "query() builds its string via URLSearchParams (correct escaping)");
assert.match(queryHelper, /text \? `\?\$\{text\}` : ""/, "query() returns an empty string (no bare '?') when there are no params");

const clearMethod = matchMethodBlock(queryApi, /\n {2}clearHistory\(/);
assert.match(clearMethod, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/history`/, "clearHistory targets QUERY_BASE plus the connection id plus /history (no query id -- clears all)");
assert.match(clearMethod, /method:\s*"DELETE"/, "clearHistory issues DELETE");
assert.match(clearMethod, /expectedStatuses:\s*\[204\]/, "clearHistory expects a 204 No Content response");

assert.ok(packageJson.scripts["test:query-history"], "package.json registers test:query-history");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-history"),
  "test:query runs test:query-history"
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
