import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#getPrimaryKey: verifies the route's
// current implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}getPrimaryKey\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#getPrimaryKey is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}getPrimaryKey\(/);

assert.match(method, /schemaName\?:\s*string/, "getPrimaryKey accepts an optional schemaName");
assert.match(method, /this\.request<TablePkResponse>\(/, "getPrimaryKey routes through the shared request() helper and returns a TablePkResponse");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "getPrimaryKey builds its path via the shared tablePath() helper");
assert.match(method, /\/pk\$\{query\(\{\s*schema_name:\s*schemaName\s*\}\)\}/, "getPrimaryKey appends /pk plus the serialized schema_name query param");
assert.match(method, /"GET"/, "getPrimaryKey issues GET");
assert.match(method, /undefined,\s*\n\s*\[200\]/, "getPrimaryKey sends no request body and expects 200");

assert.ok(packageJson.scripts["test:tables-get-primary-key"], "package.json registers test:tables-get-primary-key");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-get-primary-key"),
  "test:tables runs test:tables-get-primary-key"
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
