import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#explainStream: verifies it targets the
// /{connection_id}/explain route via the shared openStream() SSE plumbing,
// with the connection id percent-encoded -- independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n  explainStream\(/);

assert.match(method, /connectionId: string/, "explainStream takes a connectionId param");
assert.match(method, /body: AiOptimizeRequest/, "explainStream takes an AiOptimizeRequest body (sql + use_thinking_model)");
assert.match(method, /this\.openStream\(/, "explainStream delegates to the shared SSE opener");
assert.ok(
  method.includes("`${AI_BASE}/${encodeURIComponent(connectionId)}/explain`"),
  "explainStream uses the expected path template with the connection id percent-encoded"
);

// explainStream and optimize() both accept sql via AiOptimizeRequest but hit
// different routes -- guard against them ever being collapsed onto the same path.
assert.notEqual(
  method.match(/`\$\{AI_BASE\}[^`]*`/)?.[0],
  matchMethodBlock(aiApi, /\n  optimize\(/).match(/`\$\{AI_BASE\}[^`]*`/)?.[0],
  "explainStream and optimize target distinct routes despite sharing a request type"
);

assert.ok(
  packageJson.scripts["test:ai-explain-stream"],
  "package.json registers test:ai-explain-stream"
);
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-explain-stream"),
  "test:ai runs test:ai-explain-stream"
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
