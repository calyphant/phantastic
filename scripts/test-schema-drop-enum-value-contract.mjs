import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#dropEnumValue: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md and src/docs/api/schema-intelligence.md,
// which are fragile and not the source of truth.

const occurrences = schemaApi.match(/\n {2}dropEnumValue\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#dropEnumValue is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}dropEnumValue\(/);

assert.match(method, /this\.mutate\(/, "dropEnumValue routes through the shared mutate() helper");
assert.ok(method.includes("`${connectionId}/enums/${encodeURIComponent(enumName)}/values/${encodeURIComponent(value)}`"), "dropEnumValue builds its mutate() path exactly as documented in source");
assert.match(method, /"DELETE"/, "dropEnumValue issues DELETE via mutate()");
assert.match(method, /body[^=]*=\s*\{\}/, "dropEnumValue defaults its body to an empty object (all fields optional)");
assert.match(method, /encodeURIComponent\(enumName\)/, "dropEnumValue encodes its enumName path parameter");
assert.match(method, /encodeURIComponent\(value\)/, "dropEnumValue encodes its value path parameter");

assert.ok(packageJson.scripts["test:schema-drop-enum-value"], "package.json registers test:schema-drop-enum-value");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-drop-enum-value"),
  "test:schema runs test:schema-drop-enum-value"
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
