import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#saved (list saved queries): verifies it
// targets GET /{connectionId}/saved with no request body -- independent of
// query.md.

const method = matchMethodBlock(queryApi, /\n {2}saved\(/);
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/saved`/, "saved builds its URL from QUERY_BASE plus the connection id plus /saved");
assert.match(method, /token,\s*auth:\s*true,\s*signal/, "saved forwards token/auth/signal to the shared client");
assert.doesNotMatch(method, /method:/, "saved defaults to GET (no explicit method override)");
assert.doesNotMatch(method, /body:/, "saved (list) sends no request body");

assert.ok(packageJson.scripts["test:query-saved-list"], "package.json registers test:query-saved-list");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-saved-list"),
  "test:query runs test:query-saved-list"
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
