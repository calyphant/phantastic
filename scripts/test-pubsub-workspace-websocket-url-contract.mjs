import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for PubSubApi#workspaceWebSocketUrl: verifies it
// validates its inputs, builds the ws(s) URL from the HTTP client URL, and
// attaches the token as a query parameter -- independent of
// src/docs/api/sse-pubsub-websocket.md, which is fragile and not the source
// of truth.

const method = matchMethodBlock(pubsubApi, /\n {2}workspaceWebSocketUrl\(/);

assert.match(method, /workspaceId: string, token: string/, "workspaceWebSocketUrl takes workspaceId and token params");
assert.match(method, /ApiResult<string>/, "workspaceWebSocketUrl returns an ApiResult<string>");
assert.match(method, /mergeValidationResults\(/, "workspaceWebSocketUrl merges validation results");
assert.match(method, /validateWorkspaceIdInput\(workspaceId\)/, "workspaceWebSocketUrl validates workspaceId");
assert.match(method, /validateWebSocketTokenInput\(token\)/, "workspaceWebSocketUrl validates token");
assert.match(method, /if \(!validation\.valid\) return validationFailure\(validation\.errors\);/, "workspaceWebSocketUrl short-circuits on invalid input");

// Validation must precede URL construction.
const validationIndex = method.search(/if \(!validation\.valid\)/);
const urlBuildIndex = method.search(/this\.client\.url\(/);
assert.ok(validationIndex !== -1 && urlBuildIndex !== -1 && validationIndex < urlBuildIndex, "workspaceWebSocketUrl validates before building the URL");

assert.match(method, /this\.client\.url\(`\$\{WORKSPACE_WS_PATH\}\/\$\{encodeURIComponent\(workspaceId\)\}\/ws`\)/, "workspaceWebSocketUrl builds its HTTP path from WORKSPACE_WS_PATH plus an encoded workspaceId plus /ws");
assert.match(method, /websocketUrlFromHttpUrl\(httpUrl\)/, "workspaceWebSocketUrl converts the http(s) URL to ws(s) via websocketUrlFromHttpUrl()");
assert.match(method, /url\.searchParams\.set\("token", token\)/, "workspaceWebSocketUrl attaches the token as a 'token' query parameter");
assert.match(method, /return success\(url\.toString\(\), 200, "text\/plain"\)/, "workspaceWebSocketUrl returns the serialized URL as a success result");

// Must never leak the token into an Authorization header -- the doc's
// WebSocket handshake mandate is that the token travels only in the query
// string, but this is asserted here as an implementation invariant, not a
// doc citation.
assert.doesNotMatch(method, /Authorization/, "workspaceWebSocketUrl never sets an Authorization header");

assert.match(pubsubApi, /const WORKSPACE_WS_PATH = "\/teams\/workspaces";/, "WORKSPACE_WS_PATH is declared as /teams/workspaces");

assert.ok(
  packageJson.scripts["test:pubsub-workspace-websocket-url"],
  "package.json registers test:pubsub-workspace-websocket-url"
);
assert.ok(packageJson.scripts["test:pubsub"], "package.json includes aggregate test:pubsub script");
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-workspace-websocket-url"),
  "test:pubsub runs test:pubsub-workspace-websocket-url"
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
