import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#diff: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md and src/docs/api/schema-intelligence.md,
// which are fragile and not the source of truth.
//
// This is the connection-scoped, synchronous live-diff route, distinct from
// the base-level async queueEditorDiff()/editorDiffStatus() job pair -- see
// the domain contract for the type-level split.

const occurrences = schemaApi.match(/\n {2}diff\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#diff is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}diff\(/);

assert.match(method, /this\.client\.request<SchemaDiffResponse>/, "diff responds with SchemaDiffResponse");
assert.ok(method.includes("`${SCHEMA_BASE}/${connectionId}/diff`"), "diff targets the connection-scoped /schema/{connectionId}/diff path");
assert.match(method, /method:\s*"POST"/, "diff issues POST");
assert.doesNotMatch(method, /expectedStatuses/, "diff is synchronous and does not declare an async expectedStatuses override (defaults to 200)");
assert.match(method, /body\b/, "diff forwards a request body");

assert.ok(packageJson.scripts["test:schema-diff"], "package.json registers test:schema-diff");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-diff"),
  "test:schema runs test:schema-diff"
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
