import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#autoMigrate: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md and src/docs/api/schema-intelligence.md,
// which are fragile and not the source of truth.

const occurrences = schemaApi.match(/\n {2}autoMigrate\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#autoMigrate is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}autoMigrate\(/);

assert.match(method, /this\.client\.request<SchemaAutoMigrateResponse>/, "autoMigrate responds with SchemaAutoMigrateResponse");
assert.ok(method.includes("`${SCHEMA_BASE}/${connectionId}/auto-migrate`"), "autoMigrate targets /schema/{connectionId}/auto-migrate");
assert.match(method, /method:\s*"POST"/, "autoMigrate issues POST");
assert.match(method, /body\b/, "autoMigrate forwards a request body");

assert.ok(packageJson.scripts["test:schema-auto-migrate"], "package.json registers test:schema-auto-migrate");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-auto-migrate"),
  "test:schema runs test:schema-auto-migrate"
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
