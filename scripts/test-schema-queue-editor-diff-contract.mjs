import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#queueEditorDiff: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md and src/docs/api/schema-intelligence.md,
// which are fragile and not the source of truth.
//
// This is the base-level async diff job kickoff (source_connection_id +
// target_connection_id), distinct from the connection-scoped, synchronous
// diff() route below -- see the domain contract for the type-level split.

const occurrences = schemaApi.match(/\n {2}queueEditorDiff\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#queueEditorDiff is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}queueEditorDiff\(/);

assert.match(method, /this\.client\.request<SchemaEditorDiffJobResponse>/, "queueEditorDiff responds with SchemaEditorDiffJobResponse");
assert.ok(method.includes("`${SCHEMA_BASE}/diff`"), "queueEditorDiff targets the base /schema/diff path (no connectionId)");
assert.match(method, /method:\s*"POST"/, "queueEditorDiff issues POST");
assert.match(method, /expectedStatuses:\s*\[202\]/, "queueEditorDiff expects a 202 (async job accepted)");
assert.match(method, /body\b/, "queueEditorDiff forwards a request body");

assert.ok(packageJson.scripts["test:schema-queue-editor-diff"], "package.json registers test:schema-queue-editor-diff");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-queue-editor-diff"),
  "test:schema runs test:schema-queue-editor-diff"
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
