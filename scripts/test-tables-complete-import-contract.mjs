import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#completeImport: verifies the route's
// current implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}completeImport\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#completeImport is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}completeImport\(/);

assert.match(method, /params:\s*TableImportCompleteParams/, "completeImport requires a TableImportCompleteParams (import_session_id is mandatory, no default)");
assert.match(method, /this\.request<TableImportCompleteResponse>\(/, "completeImport routes through the shared request() helper and returns a TableImportCompleteResponse");
assert.match(method, /\$\{TABLES_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/import\/complete\$\{query\(params\)\}/, "completeImport targets TABLES_BASE plus an encoded connectionId plus /import/complete plus the serialized params (import_session_id travels as a query param, not a body field)");
assert.match(method, /"POST"/, "completeImport issues POST");
assert.match(method, /undefined,\s*\n\s*\[200\]/, "completeImport sends no request body and expects 200");

assert.ok(packageJson.scripts["test:tables-complete-import"], "package.json registers test:tables-complete-import");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-complete-import"),
  "test:tables runs test:tables-complete-import"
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
