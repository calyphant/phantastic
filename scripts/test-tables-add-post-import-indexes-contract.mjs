import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#addPostImportIndexes: verifies the
// route's current implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}addPostImportIndexes\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#addPostImportIndexes is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}addPostImportIndexes\(/);

assert.match(method, /body:\s*TableSchemaShortcutBaseRequest\s*&\s*\{\s*table_name:\s*string;\s*indexes:\s*TablePostImportIndex\[\]\s*\}/, "addPostImportIndexes requires a body extending TableSchemaShortcutBaseRequest with table_name and indexes");
assert.match(method, /this\.request<TableSchemaShortcutResponse>\(/, "addPostImportIndexes routes through the shared request() helper directly");
assert.match(method, /\$\{TABLES_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/import\/schema\/add-post-import-indexes`/, "addPostImportIndexes targets TABLES_BASE plus an encoded connectionId plus /import/schema/add-post-import-indexes");
assert.match(method, /"POST"/, "addPostImportIndexes issues POST");
assert.match(method, /\[200\]/, "addPostImportIndexes expects 200");

assert.ok(packageJson.scripts["test:tables-add-post-import-indexes"], "package.json registers test:tables-add-post-import-indexes");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-add-post-import-indexes"),
  "test:tables runs test:tables-add-post-import-indexes"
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
