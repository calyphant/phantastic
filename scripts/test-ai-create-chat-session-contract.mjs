import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#createChatSession (ai.chat.v1): verifies it
// POSTs to /{connection_id}/chat/sessions, requires auth, treats only 201 as
// success (the route returns 201 Created), and percent-encodes the connection
// id -- independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n {2}createChatSession\(/);

assert.match(method, /body: AiChatSessionCreateRequest/, "createChatSession takes an AiChatSessionCreateRequest body");
assert.match(
  method,
  /this\.client\.request<AiChatSessionCreateResponse>\(/,
  "createChatSession delegates to client.request() with the create response type"
);
assert.ok(
  method.includes("`${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions`"),
  "createChatSession uses the expected path template with the connection id percent-encoded"
);
assert.match(method, /method:\s*"POST"/, "createChatSession issues POST");
assert.match(method, /auth:\s*true/, "createChatSession requires authentication");
assert.match(method, /expectedStatuses:\s*\[201\]/, "createChatSession only treats 201 as success");

assert.ok(packageJson.scripts["test:ai-create-chat-session"], "package.json registers test:ai-create-chat-session");
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-create-chat-session"),
  "test:ai runs test:ai-create-chat-session"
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
