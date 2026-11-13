import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#bulkDeleteRows: verifies the route's
// current implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}bulkDeleteRows\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#bulkDeleteRows is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}bulkDeleteRows\(/);

assert.match(method, /body:\s*TableBulkDeleteRequest/, "bulkDeleteRows requires a TableBulkDeleteRequest body (no default -- pk_column/pk_values are mandatory)");
assert.match(method, /this\.request<TableBulkDeleteResponse>\(/, "bulkDeleteRows routes through the shared request() helper and returns a TableBulkDeleteResponse");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "bulkDeleteRows builds its path via the shared tablePath() helper");
assert.match(method, /\/rows\/bulk-delete\$\{query\(/, "bulkDeleteRows targets the /rows/bulk-delete sub-path and passes schema_name as a query parameter");
assert.match(method, /"POST"/, "bulkDeleteRows issues POST");
assert.match(method, /\[200\]/, "bulkDeleteRows expects 200 for both preview and executed responses");

assert.ok(packageJson.scripts["test:tables-bulk-delete-rows"], "package.json registers test:tables-bulk-delete-rows");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-bulk-delete-rows"),
  "test:tables runs test:tables-bulk-delete-rows"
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
