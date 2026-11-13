import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#getChatSession (ai.chat.v1): verifies it GETs
// the transcript at /{connection_id}/chat/sessions/{session_id}, requires auth,
// treats only 200 as success, and percent-encodes both path segments --
// independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n {2}getChatSession\(/);

assert.match(method, /sessionId: string/, "getChatSession takes a sessionId param");
assert.match(
  method,
  /this\.client\.request<AiChatSessionResponse>\(/,
  "getChatSession delegates to client.request() with the transcript response type"
);
assert.ok(
  method.includes(
    "`${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions/${encodeURIComponent(sessionId)}`"
  ),
  "getChatSession uses the expected path template with both dynamic segments percent-encoded"
);
assert.match(method, /method:\s*"GET"/, "getChatSession issues GET");
assert.match(method, /auth:\s*true/, "getChatSession requires authentication");
assert.match(method, /expectedStatuses:\s*\[200\]/, "getChatSession only treats 200 as success");
assert.doesNotMatch(method, /,\s*body\s*[,:]/, "getChatSession does not send a body it has no business sending");

assert.ok(packageJson.scripts["test:ai-get-chat-session"], "package.json registers test:ai-get-chat-session");
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-get-chat-session"),
  "test:ai runs test:ai-get-chat-session"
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
