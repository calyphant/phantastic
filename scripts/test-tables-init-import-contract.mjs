import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#initImport: verifies the route's
// current implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}initImport\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#initImport is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}initImport\(/);

assert.match(method, /body:\s*TableImportInitRequest/, "initImport requires a TableImportInitRequest body");
assert.match(method, /this\.request<TableImportInitResponse>\(/, "initImport routes through the shared request() helper and returns a TableImportInitResponse");
assert.match(method, /\$\{TABLES_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/import\/init`/, "initImport targets TABLES_BASE plus an encoded connectionId plus /import/init (connection-scoped, not table-scoped)");
assert.match(method, /"POST"/, "initImport issues POST");
assert.match(method, /\[200\]/, "initImport expects 200 for both the ready-for-chunks and schema-changes-required shapes");

assert.ok(packageJson.scripts["test:tables-init-import"], "package.json registers test:tables-init-import");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-init-import"),
  "test:tables runs test:tables-init-import"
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
