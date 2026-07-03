import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#deleteRow: verifies the route's current
// implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}deleteRow\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#deleteRow is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}deleteRow\(/);

assert.match(method, /pkValue:\s*string \| number \| boolean/, "deleteRow accepts a pkValue of string | number | boolean");
assert.match(method, /params:\s*TableRowDeleteParams\s*=\s*\{\}/, "deleteRow defaults params to an empty object (confirmed/cascade default server-side)");
assert.match(method, /this\.request<TableRowDeleteResponse>\(/, "deleteRow routes through the shared request() helper and returns a TableRowDeleteResponse");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "deleteRow builds its path via the shared tablePath() helper");
assert.match(method, /\/rows\/\$\{encodeURIComponent\(String\(pkValue\)\)\}\$\{query\(params\)\}/, "deleteRow encodes pkValue and appends the serialized params, which is how confirmed/cascade travel");
assert.match(method, /"DELETE"/, "deleteRow issues DELETE");
assert.match(method, /undefined,\s*\n\s*\[200\]/, "deleteRow sends no body and expects 200 -- the two-phase confirm/execute flow is carried entirely by query params, not the request body");

assert.ok(packageJson.scripts["test:tables-delete-row"], "package.json registers test:tables-delete-row");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-delete-row"),
  "test:tables runs test:tables-delete-row"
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
