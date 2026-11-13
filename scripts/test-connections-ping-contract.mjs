import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#pingConnection (and its `ping()`
// alias): verifies it routes through the shared no-body POST helper with the
// right action segment and expected status, and that its classifier is
// scoped correctly -- independent of connections.md.

const alias = matchMethodBlock(connectionApi, /\n {2}ping\(/);
assert.match(alias, /return this\.pingConnection\(connectionId, credential, signal\);/, "ping() delegates to pingConnection()");

const method = matchMethodBlock(connectionApi, /\n {2}pingConnection\(/);
assert.match(method, /this\.connectionPostNoBody<ConnectionPingResponse>\(\s*connectionId,\s*"ping",\s*\[200\],\s*credential,\s*signal\s*\)/, "pingConnection routes through connectionPostNoBody with action \"ping\" and expects 200");

// The shared no-body POST helper itself validates the id, builds the
// {base}/{id}/{action} URL, and never attaches a body to a ping/heartbeat/
// refresh/retry call.
const helper = matchMethodBlock(connectionApi, /private connectionPostNoBody<T>\(/);
assert.match(helper, /validateConnectionIdInput\(connectionId\)/, "connectionPostNoBody validates connectionId before calling the network");
assert.match(helper, /`\$\{CONNECTIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/\$\{action\}`/, "connectionPostNoBody builds {base}/{id}/{action}");
assert.match(helper, /method:\s*"POST"/, "connectionPostNoBody issues POST");
assert.doesNotMatch(helper, /\bbody:/, "connectionPostNoBody never attaches a request body (all its callers are body-less actions)");

// classifyPingFailure: manual ping is share-guest-blocked and can 404, but has
// no role/keep-alive/duplicate/validation concerns.
const classifier = matchMethodBlock(connectionApi, /\n {2}classifyPingFailure\(/);
assert.match(classifier, /shareGuest: true/, "classifyPingFailure enables share-guest classification");
assert.match(classifier, /notFound: true/, "classifyPingFailure enables not-found classification");
assert.doesNotMatch(classifier, /insufficientRole: true/, "classifyPingFailure does not classify insufficient-role (any workspace member may ping)");
assert.doesNotMatch(classifier, /validation: true/, "classifyPingFailure does not classify server-side validation failures (no body to validate)");

assert.ok(packageJson.scripts["test:connections-ping"], "package.json registers test:connections-ping");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-ping"),
  "test:connections runs test:connections-ping"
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
