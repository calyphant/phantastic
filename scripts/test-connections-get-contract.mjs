import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#getConnection (and its `get()`
// alias): verifies the connection id is validated as a UUID, the route/verb/
// status are correct, and its classifier is scoped to exactly what a GET-by-id
// can fail with -- independent of connections.md.

const alias = matchMethodBlock(connectionApi, /\n {2}get\(/);
assert.match(alias, /return this\.getConnection\(connectionId, credential, signal\);/, "get() delegates to getConnection()");

const method = matchMethodBlock(connectionApi, /\n {2}getConnection\(/);
assert.match(method, /validateConnectionIdInput\(connectionId\)/, "getConnection validates connectionId before calling the network");
assert.match(method, /`\$\{CONNECTIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}`/, "getConnection builds its URL from CONNECTIONS_BASE plus a percent-encoded id");
assert.match(method, /method:\s*"GET"/, "getConnection issues GET");
assert.match(method, /expectedStatuses:\s*\[200\]/, "getConnection expects 200");

// connectionId validation is a strict UUID match, not a loose truthy check.
assert.match(connectionApi, /const UUID_PATTERN = \/\^\[0-9a-f\]\{8\}-/, "UUID_PATTERN is a real UUID regex, not a loose check");
const idValidator = matchMethodBlock(connectionApi, /function validateConnectionIdInput\(/);
assert.match(idValidator, /UUID_PATTERN\.test\(connectionId\)/, "validateConnectionIdInput tests against UUID_PATTERN");

// classifyGetFailure returns a dedicated type -- not the list route's failure
// type, which would wrongly imply workspace-context/validation are possible
// outcomes of a get-by-id call.
assert.match(connectionApi, /classifyGetFailure\(failure: ApiFailure\): ConnectionGetFailureType/, "classifyGetFailure returns ConnectionGetFailureType, not a type borrowed from another route");
const classifier = matchMethodBlock(connectionApi, /\n {2}classifyGetFailure\(/);
assert.match(classifier, /notFound: true/, "classifyGetFailure enables not-found classification");
assert.doesNotMatch(classifier, /shareGuest: true/, "classifyGetFailure does not classify share-guest rejection (share-link guests are allowed on this read route)");
assert.doesNotMatch(classifier, /workspaceContext: true/, "classifyGetFailure does not claim workspace-context is a possible failure for a get-by-id call");
assert.doesNotMatch(classifier, /validation: true/, "classifyGetFailure does not claim server-side validation is a possible failure for a get-by-id call");

// ConnectionGetFailureType itself must not silently widen back to reused unions.
const typesSource = readFileSync("src/lib/api/types.ts", "utf8");
const typeDecl = matchDeclaration(typesSource, /export type ConnectionGetFailureType =/);
assert.match(typeDecl, /"connection_not_found"/, "ConnectionGetFailureType includes connection_not_found");
assert.doesNotMatch(typeDecl, /"workspace_context_required"/, "ConnectionGetFailureType does not include workspace_context_required");
assert.doesNotMatch(typeDecl, /"validation"/, "ConnectionGetFailureType does not include validation");

assert.ok(packageJson.scripts["test:connections-get"], "package.json registers test:connections-get");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-get"),
  "test:connections runs test:connections-get"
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

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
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
