import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#getSensitiveColumns: verifies the
// route's current implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}getSensitiveColumns\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#getSensitiveColumns is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}getSensitiveColumns\(/);

assert.match(method, /this\.request<TableSensitiveColumnsListResponse>\(/, "getSensitiveColumns routes through the shared request() helper and returns a TableSensitiveColumnsListResponse");
assert.match(method, /\$\{TABLES_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/sensitive-columns`/, "getSensitiveColumns targets the same /sensitive-columns path setSensitiveColumns writes to");
assert.match(method, /"GET"/, "getSensitiveColumns issues GET");
assert.match(method, /undefined,\s*\n\s*\[200\]/, "getSensitiveColumns sends no request body and expects 200");

// getSensitiveColumns must read the exact same URL that setSensitiveColumns
// writes to -- catches the read and write sides of this config drifting to
// different paths.
const setMethod = matchMethodBlock(tablesApi, /\n {2}setSensitiveColumns\(/);
const getPath = method.match(/`\$\{TABLES_BASE\}[^`]*`/)?.[0];
const setPath = setMethod.match(/`\$\{TABLES_BASE\}[^`]*`/)?.[0];
assert.ok(getPath && setPath, "sanity: extracted path templates from both sensitive-columns routes");
assert.equal(getPath, setPath, "getSensitiveColumns targets the same URL template as setSensitiveColumns");

assert.ok(packageJson.scripts["test:tables-get-sensitive-columns"], "package.json registers test:tables-get-sensitive-columns");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-get-sensitive-columns"),
  "test:tables runs test:tables-get-sensitive-columns"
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
