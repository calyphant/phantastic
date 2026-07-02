import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#listConnections (and its `list()`
// alias): verifies pagination params are validated and serialized into a
// query string, the route/verb/status are correct, and that share-link guests
// are not rejected here (this is a read route) -- independent of connections.md.

const alias = matchMethodBlock(connectionApi, /\n {2}list\(/);
assert.match(alias, /return this\.listConnections\(params, credential, signal\);/, "list() delegates to listConnections()");
assert.match(alias, /params: ConnectionListParams = \{\}/, "list() defaults params to {} so callers can omit pagination entirely");

const method = matchMethodBlock(connectionApi, /\n {2}listConnections\(/);
assert.match(method, /validateListConnectionsInput\(params\)/, "listConnections validates pagination params before calling the network");
assert.match(method, /`\$\{CONNECTIONS_BASE\}\$\{connectionListQuery\(params\)\}`/, "listConnections builds its URL from CONNECTIONS_BASE plus a serialized query string");
assert.match(method, /method:\s*"GET"/, "listConnections issues GET");
assert.match(method, /expectedStatuses:\s*\[200\]/, "listConnections expects 200");

// connectionListQuery: only serializes limit/offset when explicitly provided,
// and never hand-rolls the query string outside URLSearchParams.
const queryBuilder = matchMethodBlock(connectionApi, /function connectionListQuery\(/);
assert.match(queryBuilder, /new URLSearchParams\(\)/, "connectionListQuery uses URLSearchParams instead of hand-rolling the query string");
assert.match(queryBuilder, /params\.limit !== undefined/, "connectionListQuery only sets limit when explicitly provided");
assert.match(queryBuilder, /params\.offset !== undefined/, "connectionListQuery only sets offset when explicitly provided");

// Client-side validation bounds match the pagination contract this SDK enforces.
const validator = matchMethodBlock(connectionApi, /function validateListConnectionsInput\(/);
assert.match(validator, /params\.limit < 1 \|\| params\.limit > 100/, "validateListConnectionsInput enforces a 1-100 limit bound");
assert.match(validator, /params\.offset < 0/, "validateListConnectionsInput rejects a negative offset");

// classifyListFailure: read route -- no share-guest rejection, but workspace
// context can still be required.
const classifier = matchMethodBlock(connectionApi, /\n {2}classifyListFailure\(/);
assert.match(classifier, /validation: true/, "classifyListFailure enables validation classification");
assert.match(classifier, /workspaceContext: true/, "classifyListFailure enables workspace-context classification");
assert.doesNotMatch(classifier, /shareGuest: true/, "classifyListFailure does not classify share-guest rejection (share-link guests are allowed on this read route)");

assert.ok(packageJson.scripts["test:connections-list"], "package.json registers test:connections-list");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-list"),
  "test:connections runs test:connections-list"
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
