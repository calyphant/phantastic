import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for PubSubApi#serializePingMessage: verifies it
// rejects any non-ping message type, and enforces the 64 KB client-to-server
// frame size limit before returning the serialized string.

const method = matchMethodBlock(pubsubApi, /\n {2}serializePingMessage\(/);

assert.match(method, /message: PubSubWebSocketClientMessage = \{ type: "ping" \}/, "serializePingMessage defaults its message param to { type: 'ping' }");
assert.match(method, /ApiResult<string>/, "serializePingMessage returns an ApiResult<string>");
assert.match(method, /if \(message\.type !== "ping"\)\s*\n\s*return validationFailure\(\["Only ping messages can be sent to the workspace WebSocket"\]\);/, "serializePingMessage rejects any message whose type isn't 'ping'");

assert.match(method, /const serialized = JSON\.stringify\(message\);/, "serializePingMessage serializes the message via JSON.stringify");
assert.match(method, /new TextEncoder\(\)\.encode\(serialized\)\.byteLength > MAX_WS_FRAME_BYTES/, "serializePingMessage measures the UTF-8 byte length (not the JS string length) against MAX_WS_FRAME_BYTES");
assert.match(method, /return validationFailure\(\["WebSocket message exceeds the 64 KB frame limit"\]\);/, "serializePingMessage rejects frames exceeding the byte limit");
assert.match(method, /return success\(serialized, 200, "application\/json"\);/, "serializePingMessage returns the serialized string as a success result");

// The type check must run before the size check, and the size check before
// the success return.
const typeCheckIndex = method.search(/message\.type !== "ping"/);
const sizeCheckIndex = method.search(/byteLength > MAX_WS_FRAME_BYTES/);
const successIndex = method.search(/return success\(serialized/);
assert.ok(
  typeCheckIndex !== -1 && sizeCheckIndex !== -1 && successIndex !== -1 &&
    typeCheckIndex < sizeCheckIndex && sizeCheckIndex < successIndex,
  "serializePingMessage checks type, then size, then returns success -- in that order"
);

assert.match(pubsubApi, /const MAX_WS_FRAME_BYTES = 65_536;/, "MAX_WS_FRAME_BYTES is declared as 65,536 (64 KB)");

assert.ok(
  packageJson.scripts["test:pubsub-serialize-ping-message"],
  "package.json registers test:pubsub-serialize-ping-message"
);
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-serialize-ping-message"),
  "test:pubsub runs test:pubsub-serialize-ping-message"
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
