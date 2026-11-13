import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#task: verifies the method issues the right
// HTTP verb, hits the /{connection_id}/task route with the connection id
// percent-encoded, forwards the body, and returns a plain JSON ApiResult --
// NOT a stream. The backend /task route returns a single ai.v1 envelope, it
// has no streaming variant, so this must never regress to openStream().
// Independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n  task\(/);

assert.match(method, /connectionId: string/, "task takes a connectionId param");
assert.match(method, /body: AiTaskRequest/, "task takes an AiTaskRequest body");
assert.match(
  method,
  /this\.client\.request<AiTaskResponse>\(/,
  "task delegates to client.request() -- not the SSE opener"
);
assert.ok(
  method.includes("`${AI_BASE}/${encodeURIComponent(connectionId)}/task`"),
  "task uses the expected path template with the connection id percent-encoded"
);
assert.match(method, /method:\s*"POST"/, "task issues POST");
assert.match(method, /body,/, "task forwards the request body");
assert.match(method, /auth:\s*true/, "task requires authentication");
assert.match(method, /expectedStatuses:\s*\[200\]/, "task only treats 200 as success");
assert.doesNotMatch(
  method,
  /this\.openStream/,
  "task must not route through the SSE opener -- the backend /task route is plain JSON, not text/event-stream"
);

// taskStream is a distinct, deliberate SSE sibling of task() (backend route
// /{connection_id}/task/stream) -- covered by its own contract test
// (test-ai-task-stream-contract.mjs). Guard here only that task() itself
// keeps targeting the non-streaming /task path, not that taskStream is absent.
assert.ok(
  method.includes("`${AI_BASE}/${encodeURIComponent(connectionId)}/task`"),
  "task targets /task (not /task/stream)"
);

assert.ok(packageJson.scripts["test:ai-task"], "package.json registers test:ai-task");
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-task"),
  "test:ai runs test:ai-task"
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
