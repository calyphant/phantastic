import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#listChatSessions (ai.chat.v1): verifies it
// GETs the caller's active sessions at /{connection_id}/chat/sessions, requires
// auth, treats only 200 as success, and percent-encodes the connection id --
// independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n {2}listChatSessions\(/);

assert.match(
  method,
  /this\.client\.request<AiChatSessionListResponse>\(/,
  "listChatSessions delegates to client.request() with the list response type"
);
assert.ok(
  method.includes("`${AI_BASE}/${encodeURIComponent(connectionId)}/chat/sessions`"),
  "listChatSessions uses the expected path template with the connection id percent-encoded"
);
assert.match(method, /method:\s*"GET"/, "listChatSessions issues GET");
assert.match(method, /auth:\s*true/, "listChatSessions requires authentication");
assert.match(method, /expectedStatuses:\s*\[200\]/, "listChatSessions only treats 200 as success");
assert.doesNotMatch(method, /,\s*body\s*[,:]/, "listChatSessions does not send a body it has no business sending");

// The list route and the create route share the same path but differ by verb.
const createMethod = matchMethodBlock(aiApi, /\n {2}createChatSession\(/);
assert.match(createMethod, /method:\s*"POST"/, "createChatSession POSTs to the same path listChatSessions GETs");

assert.ok(packageJson.scripts["test:ai-list-chat-sessions"], "package.json registers test:ai-list-chat-sessions");
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-list-chat-sessions"),
  "test:ai runs test:ai-list-chat-sessions"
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
