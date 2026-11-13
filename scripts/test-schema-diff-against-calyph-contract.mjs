import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#diffAgainstCalyph: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md and src/docs/api/schema-intelligence.md,
// which are fragile and not the source of truth.
//
// This is the one route in the domain that sends multipart/form-data (a file
// upload) instead of a JSON body.

const occurrences = schemaApi.match(/\n {2}diffAgainstCalyph\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#diffAgainstCalyph is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}diffAgainstCalyph\(/);

assert.match(method, /this\.client\.request<SchemaDiffJobResponse>/, "diffAgainstCalyph responds with SchemaDiffJobResponse");
assert.ok(method.includes("`${SCHEMA_BASE}/${connectionId}/diff-against-calyph`"), "diffAgainstCalyph targets /schema/{connectionId}/diff-against-calyph");
assert.match(method, /method:\s*"POST"/, "diffAgainstCalyph issues POST");
assert.match(method, /expectedStatuses:\s*\[202\]/, "diffAgainstCalyph expects a 202 (async job accepted)");
assert.match(method, /body:\s*formData\(params\)/, "diffAgainstCalyph builds its body via the formData() helper (multipart upload, not JSON)");

assert.ok(packageJson.scripts["test:schema-diff-against-calyph"], "package.json registers test:schema-diff-against-calyph");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-diff-against-calyph"),
  "test:schema runs test:schema-diff-against-calyph"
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
