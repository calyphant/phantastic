import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const pubsubApi = readFileSync("src/lib/api/engine/pubsub.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for PubSubApi#parseWebSocketMessage: verifies it
// rejects malformed JSON/non-object payloads, special-cases ping/pong before
// full envelope validation, and validates the workspace event envelope
// (including an optional expected-workspace-id match) otherwise.

const method = matchMethodBlock(pubsubApi, /\n {2}parseWebSocketMessage\(/);

assert.match(method, /data: string,\s*\n\s*expectedWorkspaceId\?: string/, "parseWebSocketMessage accepts the raw data string plus an optional expectedWorkspaceId");
assert.match(method, /ApiResult<PubSubWebSocketServerMessage>/, "parseWebSocketMessage returns an ApiResult<PubSubWebSocketServerMessage>");

// JSON.parse must be wrapped in try/catch, converting a throw into a
// validation failure rather than letting it propagate.
assert.match(method, /try \{\s*\n\s*parsed = JSON\.parse\(data\);\s*\n\s*\} catch \{\s*\n\s*return validationFailure\(\["WebSocket message must be valid JSON"\]\);/, "parseWebSocketMessage catches JSON.parse failures and returns a validation failure");

assert.match(method, /if \(!isRecord\(parsed\)\) return validationFailure\(\["WebSocket message must be an object"\]\);/, "parseWebSocketMessage rejects non-object payloads");

// ping/pong short-circuit before the full envelope validator runs (they
// don't carry workspace_id/entity_id/role fields).
assert.match(method, /if \(parsed\.type === "ping"\) return success\(\{ type: "ping" \}, 200, "application\/json"\);/, "parseWebSocketMessage recognizes { type: 'ping' } before envelope validation");
assert.match(method, /if \(parsed\.type === "pong"\) return success\(\{ type: "pong" \}, 200, "application\/json"\);/, "parseWebSocketMessage recognizes { type: 'pong' } before envelope validation");
const pingIndex = method.search(/parsed\.type === "ping"/);
const envelopeIndex = method.search(/validateEventEnvelope\(/);
assert.ok(pingIndex !== -1 && envelopeIndex !== -1 && pingIndex < envelopeIndex, "ping/pong checks run before envelope validation");

assert.match(method, /validateEventEnvelope\(parsed, expectedWorkspaceId\)/, "parseWebSocketMessage validates the envelope, forwarding expectedWorkspaceId");
assert.match(method, /if \(!validation\.valid\) return validationFailure\(validation\.errors\);/, "parseWebSocketMessage returns a validation failure when the envelope is invalid");
assert.match(method, /return success\(parsed as PubSubWebSocketServerMessage, 200, "application\/json"\);/, "parseWebSocketMessage returns the parsed payload as a success result once validated");

// validateEventEnvelope itself: field-level correctness.
const envelopeValidator = matchMethodBlock(pubsubApi, /function validateEventEnvelope\(/);
assert.match(envelopeValidator, /typeof value\.event !== "string" \|\| value\.event\.length < 1 \|\| value\.event\.length > 64/, "validateEventEnvelope enforces event is a 1-64 char string");
assert.match(envelopeValidator, /typeof value\.workspace_id !== "string" \|\| !UUID_PATTERN\.test\(value\.workspace_id\)/, "validateEventEnvelope enforces workspace_id is a UUID");
assert.match(envelopeValidator, /if \(expectedWorkspaceId && value\.workspace_id !== expectedWorkspaceId\)/, "validateEventEnvelope rejects a workspace_id mismatch against expectedWorkspaceId when provided");
assert.match(envelopeValidator, /value\.entity_id !== null &&\s*\n\s*value\.entity_id !== undefined &&\s*\n\s*\(typeof value\.entity_id !== "string" \|\| value\.entity_id\.length > 64\)/, "validateEventEnvelope allows entity_id to be null/undefined, otherwise enforces a <=64 char string");
assert.match(envelopeValidator, /value\.role !== null &&\s*\n\s*value\.role !== undefined &&\s*\n\s*\(typeof value\.role !== "string" \|\| value\.role\.length > 32\)/, "validateEventEnvelope allows role to be null/undefined, otherwise enforces a <=32 char string");
assert.match(envelopeValidator, /return \{ valid: errors\.length === 0, errors \};/, "validateEventEnvelope's validity is derived from an empty errors array, not a separate flag that could drift");

assert.ok(
  packageJson.scripts["test:pubsub-parse-websocket-message"],
  "package.json registers test:pubsub-parse-websocket-message"
);
assert.ok(
  packageJson.scripts["test:pubsub"].includes("npm run test:pubsub-parse-websocket-message"),
  "test:pubsub runs test:pubsub-parse-websocket-message"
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
