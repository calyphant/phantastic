import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#refreshConnection (and its
// `refresh()` alias): verifies it routes through the shared no-body POST
// helper expecting 200 (the refresh itself always returns 200, even when the
// underlying re-test failed -- callers must inspect the returned `status`
// field, not the HTTP status), and that its failure type is an alias of the
// ping failure type -- independent of connections.md.

const alias = matchMethodBlock(connectionApi, /\n {2}refresh\(/);
assert.match(alias, /return this\.refreshConnection\(connectionId, credential, signal\);/, "refresh() delegates to refreshConnection()");

const method = matchMethodBlock(connectionApi, /\n {2}refreshConnection\(/);
assert.match(method, /this\.connectionPostNoBody<ConnectionResponse>\(\s*connectionId,\s*"refresh",\s*\[200\],\s*credential,\s*signal\s*\)/, "refreshConnection routes through connectionPostNoBody with action \"refresh\", expects 200, and resolves a full ConnectionResponse");

// classifyRefreshFailure is declared as an alias of ConnectionPingFailureType
// in types.ts, and the classifier body itself must actually match ping's shape
// (share-guest + not-found, nothing else) -- catches the alias silently
// drifting from the classifier's real behavior.
const typesSource = readFileSync("src/lib/api/types.ts", "utf8");
assert.match(typesSource, /export type ConnectionRefreshFailureType = ConnectionPingFailureType;/, "ConnectionRefreshFailureType is declared as an alias of ConnectionPingFailureType");

const classifier = matchMethodBlock(connectionApi, /\n {2}classifyRefreshFailure\(/);
assert.match(classifier, /shareGuest: true/, "classifyRefreshFailure enables share-guest classification");
assert.match(classifier, /notFound: true/, "classifyRefreshFailure enables not-found classification");
assert.doesNotMatch(classifier, /insufficientRole: true/, "classifyRefreshFailure does not classify insufficient-role (any workspace member may refresh)");
assert.doesNotMatch(classifier, /validation: true/, "classifyRefreshFailure does not classify server-side validation failures (no body to validate)");

assert.ok(packageJson.scripts["test:connections-refresh"], "package.json registers test:connections-refresh");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-refresh"),
  "test:connections runs test:connections-refresh"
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
