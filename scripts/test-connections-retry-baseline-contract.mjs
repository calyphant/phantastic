import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const typesSource = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#retryBaseline: verifies it routes
// through the shared no-body POST helper with the "baseline/retry" action
// segment (a nested route, not a flat one), expects 200, and that its
// classifier requires elevated role like a delete -- independent of
// connections.md.

const method = matchMethodBlock(connectionApi, /\n {2}retryBaseline\(/);
assert.match(method, /this\.connectionPostNoBody<ConnectionResponse>\(\s*connectionId,\s*"baseline\/retry",\s*\[200\],\s*credential,\s*signal\s*\)/, "retryBaseline routes through connectionPostNoBody with action \"baseline/retry\" and expects 200");

// classifyRetryBaselineFailure is declared as an alias of
// ConnectionDeleteFailureType (both are owner/admin-gated, id-scoped actions
// with no body to validate) -- catches the alias silently drifting.
assert.match(typesSource, /export type ConnectionRetryBaselineFailureType = ConnectionDeleteFailureType;/, "ConnectionRetryBaselineFailureType is declared as an alias of ConnectionDeleteFailureType");

const classifier = matchMethodBlock(connectionApi, /\n {2}classifyRetryBaselineFailure\(/);
assert.match(classifier, /shareGuest: true/, "classifyRetryBaselineFailure enables share-guest classification");
assert.match(classifier, /insufficientRole: true/, "classifyRetryBaselineFailure enables insufficient-role classification (owner/admin only)");
assert.match(classifier, /notFound: true/, "classifyRetryBaselineFailure enables not-found classification");
assert.doesNotMatch(classifier, /validation: true/, "classifyRetryBaselineFailure does not classify server-side validation failures (no body to validate)");

assert.ok(packageJson.scripts["test:connections-retry-baseline"], "package.json registers test:connections-retry-baseline");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-retry-baseline"),
  "test:connections runs test:connections-retry-baseline"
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
