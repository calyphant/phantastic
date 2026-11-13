import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#chatTurnStream (ai.chat.v1): verifies it sends
// one user turn to /{connection_id}/chat/sessions/{session_id} via the shared
// SSE opener, percent-encodes both path segments, takes an AiChatTurnRequest,
// and forwards an optional Idempotency-Key so a retried turn is not double
// charged -- independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n {2}chatTurnStream\(/);

assert.match(method, /sessionId: string/, "chatTurnStream takes a sessionId param");
assert.match(method, /body: AiChatTurnRequest/, "chatTurnStream takes an AiChatTurnRequest body");
assert.match(method, /this\.openStream\(/, "chatTurnStream delegates to the shared SSE opener");
assert.ok(
  method.includes(
    "`${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions/${encodeURIComponent(sessionId)}`"
  ),
  "chatTurnStream uses the expected path template with both dynamic segments percent-encoded"
);
assert.match(
  method,
  /Idempotency-Key/,
  "chatTurnStream forwards an Idempotency-Key so a retried turn is not double-charged"
);

// The turn route and the transcript route share the same path but differ by
// verb -- guard against them ever being collapsed onto the same call shape.
const getMethod = matchMethodBlock(aiApi, /\n {2}getChatSession\(/);
assert.doesNotMatch(getMethod, /this\.openStream\(/, "getChatSession is a plain GET, not an SSE stream");

assert.ok(packageJson.scripts["test:ai-chat-turn-stream"], "package.json registers test:ai-chat-turn-stream");
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-chat-turn-stream"),
  "test:ai runs test:ai-chat-turn-stream"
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
