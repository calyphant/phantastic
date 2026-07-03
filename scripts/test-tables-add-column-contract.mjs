import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#addColumn: verifies the route's current
// implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}addColumn\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#addColumn is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}addColumn\(/);

assert.match(method, /body:\s*TableSchemaColumnRequest/, "addColumn requires a TableSchemaColumnRequest body");
assert.match(method, /return this\.schemaShortcut\(connectionId,\s*tableName,\s*"columns",\s*body,\s*signal\)/, "addColumn delegates to the shared schemaShortcut() helper with suffix \"columns\"");

const helper = matchMethodBlock(tablesApi, /private schemaShortcut\(/);
assert.match(helper, /this\.tablePath\(connectionId,\s*tableName\)/, "schemaShortcut() builds its path via the shared tablePath() helper");
assert.match(helper, /\/schema\/\$\{suffix\}/, "schemaShortcut() appends /schema/{suffix}");
assert.match(helper, /"POST"/, "schemaShortcut() issues POST");
assert.match(helper, /\[200\]/, "schemaShortcut() expects 200");
assert.match(helper, /Promise<ApiResult<TableSchemaShortcutResponse>>/, "schemaShortcut() returns an ApiResult<TableSchemaShortcutResponse>");

assert.ok(packageJson.scripts["test:tables-add-column"], "package.json registers test:tables-add-column");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-add-column"),
  "test:tables runs test:tables-add-column"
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
