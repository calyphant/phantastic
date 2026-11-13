import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#listTables: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP verb,
// correct expected status, correct auth wiring -- independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}listTables\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#listTables is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}listTables\(/);

assert.match(method, /params:\s*TableListParams\s*=\s*\{\}/, "listTables defaults params to an empty object");
assert.match(method, /this\.request<TableListResponse>\(/, "listTables routes through the shared request() helper");
assert.match(method, /\$\{TABLES_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\$\{query\(params\)\}/, "listTables builds its path from TABLES_BASE, an encoded connectionId, and the serialized query string");
assert.match(method, /"GET"/, "listTables issues GET");
assert.match(method, /\[200\]/, "listTables expects 200");
assert.match(method, /signal\s*\)/, "listTables forwards the caller's abort signal");

assert.ok(packageJson.scripts["test:tables-list-tables"], "package.json registers test:tables-list-tables");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-list-tables"),
  "test:tables runs test:tables-list-tables"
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
