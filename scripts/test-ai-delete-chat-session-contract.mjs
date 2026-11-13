import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#deleteChatSession (ai.chat.v1): verifies it
// DELETEs /{connection_id}/chat/sessions/{session_id}, requires auth, treats
// only 204 No Content as success, and percent-encodes both path segments --
// independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n {2}deleteChatSession\(/);

assert.match(method, /sessionId: string/, "deleteChatSession takes a sessionId param");
assert.match(
  method,
  /this\.client\.request<void>\(/,
  "deleteChatSession delegates to client.request() returning void (204 No Content)"
);
assert.ok(
  method.includes(
    "`${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions/${encodeURIComponent(sessionId)}`"
  ),
  "deleteChatSession uses the expected path template with both dynamic segments percent-encoded"
);
assert.match(method, /method:\s*"DELETE"/, "deleteChatSession issues DELETE");
assert.match(method, /auth:\s*true/, "deleteChatSession requires authentication");
assert.match(method, /expectedStatuses:\s*\[204\]/, "deleteChatSession only treats 204 as success");

assert.ok(packageJson.scripts["test:ai-delete-chat-session"], "package.json registers test:ai-delete-chat-session");
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-delete-chat-session"),
  "test:ai runs test:ai-delete-chat-session"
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
