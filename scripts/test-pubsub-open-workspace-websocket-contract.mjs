import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for PubSubApi#openWorkspaceWebSocket: verifies it
// reuses workspaceWebSocketUrl() for URL construction, falls back to the
// global WebSocket constructor when none is injected, and fails cleanly
// (rather than throwing) when no WebSocket implementation is available.

const method = matchMethodBlock(pubsubApi, /\n {2}openWorkspaceWebSocket\(/);

assert.match(method, /workspaceId: string,\s*\n\s*token: string,\s*\n\s*protocols\?: string \| string\[\],\s*\n\s*webSocketConstructor\?: typeof WebSocket \| null/, "openWorkspaceWebSocket accepts workspaceId, token, optional protocols, and an optional injectable WebSocket constructor");
assert.match(method, /ApiResult<WebSocket>/, "openWorkspaceWebSocket returns an ApiResult<WebSocket>");
assert.match(method, /this\.workspaceWebSocketUrl\(workspaceId, token\)/, "openWorkspaceWebSocket delegates URL construction to workspaceWebSocketUrl()");
assert.match(method, /if \(!url\.ok\) return url;/, "openWorkspaceWebSocket propagates a failed URL result instead of proceeding");

// The URL failure must be checked before touching the WebSocket constructor.
const urlCheckIndex = method.search(/if \(!url\.ok\)/);
const constructorIndex = method.search(/webSocketConstructor \?\?/);
assert.ok(urlCheckIndex !== -1 && constructorIndex !== -1 && urlCheckIndex < constructorIndex, "openWorkspaceWebSocket checks the URL result before resolving a WebSocket constructor");

assert.match(method, /webSocketConstructor \?\?\s*\n\s*\(typeof globalThis\.WebSocket === "undefined" \? null : globalThis\.WebSocket\)/, "openWorkspaceWebSocket falls back to globalThis.WebSocket only when none is injected, and to null when globalThis.WebSocket is unavailable");
assert.match(method, /if \(!WebSocketConstructor\) return validationFailure\(\["WebSocket is not available"\]\)/, "openWorkspaceWebSocket returns a validation failure (not a throw) when no WebSocket implementation exists");
assert.match(method, /return success\(new WebSocketConstructor\(url\.data, protocols\), 101, "application\/json"\)/, "openWorkspaceWebSocket constructs the socket from the resolved URL and protocols, tagging the result with status 101");

assert.ok(
  packageJson.scripts["test:pubsub-open-workspace-websocket"],
  "package.json registers test:pubsub-open-workspace-websocket"
);
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-open-workspace-websocket"),
  "test:pubsub runs test:pubsub-open-workspace-websocket"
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
