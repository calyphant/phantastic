import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#heartbeatConnection (and its
// `heartbeat()` alias): verifies it expects 202 (not 200 -- this is a
// fire-and-forget async pulse, not a synchronous ping), that its response
// type is a literal "acknowledged" status, and that its classifier does not
// treat share-link guests as blocked (heartbeats keep databases awake for
// read-only viewers too) -- independent of connections.md.

const alias = matchMethodBlock(connectionApi, /\n {2}heartbeat\(/);
assert.match(alias, /return this\.heartbeatConnection\(connectionId, credential, signal\);/, "heartbeat() delegates to heartbeatConnection()");

const method = matchMethodBlock(connectionApi, /\n {2}heartbeatConnection\(/);
assert.match(method, /this\.connectionPostNoBody<ConnectionHeartbeatResponse>\(\s*connectionId,\s*"heartbeat",\s*\[202\],\s*credential,\s*signal\s*\)/, "heartbeatConnection routes through connectionPostNoBody with action \"heartbeat\" and expects 202");

// This is the one no-body POST action whose expected status differs from
// ping/refresh/retry -- catches a copy-paste that silently reverts it to 200.
assert.doesNotMatch(method, /\[200\]/, "heartbeatConnection does not accept 200 as its expected status (must stay 202)");

// ConnectionHeartbeatResponse.status is a literal, not a general string --
// catches it silently widening to `string` in a refactor.
const responseType = matchBlock(types, /export interface ConnectionHeartbeatResponse \{/);
assert.match(responseType, /status:\s*"acknowledged";/, "ConnectionHeartbeatResponse.status is the literal \"acknowledged\", not a general string");

// classifyHeartbeatFailure: share-link guests are explicitly allowed on this
// route (per the no-body helper contract), so shareGuest must not be enabled.
const classifier = matchMethodBlock(connectionApi, /\n {2}classifyHeartbeatFailure\(/);
assert.match(classifier, /notFound: true/, "classifyHeartbeatFailure enables not-found classification");
assert.doesNotMatch(classifier, /shareGuest: true/, "classifyHeartbeatFailure does not classify share-guest rejection (heartbeats are allowed for share-link guests)");
assert.doesNotMatch(classifier, /insufficientRole: true/, "classifyHeartbeatFailure does not classify insufficient-role");

// ConnectionHeartbeatFailureType itself excludes share_guest_forbidden.
const failureType = matchDeclaration(types, /export type ConnectionHeartbeatFailureType =/);
assert.match(failureType, /Exclude<ConnectionAuthFailureType, "share_guest_forbidden">/, "ConnectionHeartbeatFailureType excludes share_guest_forbidden from the shared auth union");

assert.ok(packageJson.scripts["test:connections-heartbeat"], "package.json registers test:connections-heartbeat");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-heartbeat"),
  "test:connections runs test:connections-heartbeat"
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

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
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
