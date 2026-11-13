import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#deleteConnection (and its `delete()`
// alias): verifies the connection id is validated, the route/verb/status are
// correct (204, no body), and its classifier requires elevated role --
// independent of connections.md.

const alias = matchMethodBlock(connectionApi, /\n {2}delete\(/);
assert.match(alias, /return this\.deleteConnection\(connectionId, credential, signal\);/, "delete() delegates to deleteConnection()");
assert.match(alias, /Promise<ApiResult<void>>/, "delete() is typed to resolve ApiResult<void> (no response body)");

const method = matchMethodBlock(connectionApi, /\n {2}deleteConnection\(/);
assert.match(method, /validateConnectionIdInput\(connectionId\)/, "deleteConnection validates connectionId before calling the network");
assert.match(method, /this\.client\.request<void>\(`\$\{CONNECTIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}`/, "deleteConnection targets CONNECTIONS_BASE/{id} typed as void");
assert.match(method, /method:\s*"DELETE"/, "deleteConnection issues DELETE");
assert.match(method, /expectedStatuses:\s*\[204\]/, "deleteConnection expects 204 (no content), not 200");
assert.doesNotMatch(method, /\bbody:/, "deleteConnection does not send a request body it has no business sending");

// classifyDeleteFailure: destructive route -- requires role + not-found, but
// no keep-alive-tier or duplicate concepts apply to a delete.
const classifier = matchMethodBlock(connectionApi, /\n {2}classifyDeleteFailure\(/);
assert.match(classifier, /shareGuest: true/, "classifyDeleteFailure enables share-guest classification");
assert.match(classifier, /insufficientRole: true/, "classifyDeleteFailure enables insufficient-role classification (owner/admin only)");
assert.match(classifier, /notFound: true/, "classifyDeleteFailure enables not-found classification");
assert.doesNotMatch(classifier, /keepAliveTier: true/, "classifyDeleteFailure does not classify keep-alive tier failures");
assert.doesNotMatch(classifier, /duplicate: true/, "classifyDeleteFailure does not classify duplicate/conflict failures");
assert.doesNotMatch(classifier, /validation: true/, "classifyDeleteFailure does not classify server-side validation failures (nothing but the id to validate)");

assert.ok(packageJson.scripts["test:connections-delete"], "package.json registers test:connections-delete");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-delete"),
  "test:connections runs test:connections-delete"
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
