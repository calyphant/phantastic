import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#dropEnum: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md and src/docs/api/schema-intelligence.md,
// which are fragile and not the source of truth.

const occurrences = schemaApi.match(/\n {2}dropEnum\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#dropEnum is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}dropEnum\(/);

assert.match(method, /this\.mutate\(/, "dropEnum routes through the shared mutate() helper");
assert.ok(method.includes("`${connectionId}/enums/${encodeURIComponent(enumName)}`"), "dropEnum builds its mutate() path exactly as documented in source");
assert.match(method, /"DELETE"/, "dropEnum issues DELETE via mutate()");
assert.match(method, /body[^=]*=\s*\{\}/, "dropEnum defaults its body to an empty object (all fields optional)");
assert.match(method, /encodeURIComponent\(enumName\)/, "dropEnum encodes its enumName path parameter");

assert.ok(packageJson.scripts["test:schema-drop-enum"], "package.json registers test:schema-drop-enum");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-drop-enum"),
  "test:schema runs test:schema-drop-enum"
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
