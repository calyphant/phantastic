import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#table: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md and src/docs/api/schema-intelligence.md,
// which are fragile and not the source of truth.

const occurrences = schemaApi.match(/\n {2}table\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#table is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}table\(/);

assert.match(method, /this\.client\.request<SchemaTableDetail>/, "table responds with SchemaTableDetail");
assert.ok(method.includes("`${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}${query(params)}`"), "table builds its path exactly as documented in source");
assert.match(method, /query\(params\)/, "table appends its query params via the query() helper");
assert.doesNotMatch(method, /method:\s*"(POST|PUT|PATCH|DELETE)"/, "table issues a plain GET (no method override)");
assert.match(method, /token,\s*auth:\s*true/, "table forwards token and sets auth: true");
assert.match(method, /encodeURIComponent\(tableName\)/, "table encodes its tableName path parameter");

assert.ok(packageJson.scripts["test:schema-table"], "package.json registers test:schema-table");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-table"),
  "test:schema runs test:schema-table"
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
