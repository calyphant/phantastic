import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#cancel: verifies it targets
// /{connectionId}/cancel, wraps the pid in a properly-typed request body, and
// routes through the shared client -- independent of query.md.

const method = matchMethodBlock(queryApi, /\n {2}cancel\(/);
assert.match(method, /`\$\{QUERY_BASE\}\/\$\{connectionId\}\/cancel`/, "cancel builds its URL from QUERY_BASE plus the connection id plus /cancel");
assert.match(method, /method:\s*"POST"/, "cancel issues POST");
assert.match(method, /body:\s*\{\s*pid\s*\}\s*satisfies QueryCancelRequest/, "cancel sends { pid } typed as QueryCancelRequest, not an untyped object");
assert.match(method, /token,/, "cancel forwards the caller's token");
assert.match(method, /auth:\s*true/, "cancel marks the request as authenticated");
assert.match(method, /signal,/, "cancel forwards the caller's AbortSignal");
assert.match(method, /this\.client\.request</, "cancel routes through the shared client");

// cancel takes the pid as a plain number parameter, not a pre-built request
// object -- guards against a caller having to hand-construct the request body.
assert.match(method, /cancel\(\s*connectionId:\s*string,\s*pid:\s*number,/, "cancel's public signature accepts a plain numeric pid");

assert.ok(packageJson.scripts["test:query-cancel"], "package.json registers test:query-cancel");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-cancel"),
  "test:query runs test:query-cancel"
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
