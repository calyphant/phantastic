import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#quota: verifies the method issues the right
// HTTP verb, hits the right URL, and requires authentication (unlike status)
// -- independent of how ai.md happens to word it.

const method = matchMethodBlock(aiApi, /\n  quota\(/);

assert.match(method, /this\.client\.request<AiQuotaResponse>\(/, "quota delegates to client.request()");
assert.ok(method.includes("`${AI_BASE}/quota`"), "quota uses expected path template");
assert.match(method, /method:\s*"GET"/, "quota issues GET");
assert.match(method, /auth:\s*true/, "quota requires authentication");
assert.match(method, /expectedStatuses:\s*\[200\]/, "quota only treats 200 as success");
assert.doesNotMatch(method, /,\s*body\s*[,:]/, "quota does not send a body it has no business sending");

assert.ok(packageJson.scripts["test:ai-quota"], "package.json registers test:ai-quota");
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-quota"),
  "test:ai runs test:ai-quota"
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
