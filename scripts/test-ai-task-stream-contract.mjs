import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#taskStream: verifies it targets the
// /{connection_id}/task/stream route via the shared openStream() SSE
// plumbing, with the connection id percent-encoded, and takes the same
// AiTaskRequest body as the non-streaming task() route -- independent of how
// ai.md words it.

const method = matchMethodBlock(aiApi, /\n {2}taskStream\(/);

assert.match(method, /connectionId: string/, "taskStream takes a connectionId param");
assert.match(method, /body: AiTaskRequest/, "taskStream takes an AiTaskRequest body (same contract as task())");
assert.match(method, /this\.openStream\(/, "taskStream delegates to the shared SSE opener");
assert.ok(
  method.includes("`${AI_BASE}/${encodeURIComponent(connectionId)}/task/stream`"),
  "taskStream uses the expected path template with the connection id percent-encoded"
);

// taskStream and task() both accept AiTaskRequest but hit different routes --
// guard against them ever being collapsed onto the same path.
const taskMethod = matchMethodBlock(aiApi, /\n {2}task\(/);
assert.notEqual(
  method.match(/`\$\{AI_BASE\}[^`]*`/)?.[0],
  taskMethod.match(/`\$\{AI_BASE\}[^`]*`/)?.[0],
  "taskStream and task target distinct routes despite sharing a request type"
);

assert.ok(packageJson.scripts["test:ai-task-stream"], "package.json registers test:ai-task-stream");
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-task-stream"),
  "test:ai runs test:ai-task-stream"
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
