import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#queryRows: verifies the route's current
// implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}queryRows\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#queryRows is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}queryRows\(/);

assert.match(method, /body:\s*TableQueryRowsRequest\s*=\s*\{\}/, "queryRows defaults body to an empty object");
assert.match(method, /this\.request<TableQueryRowsResponse>\(/, "queryRows routes through the shared request() helper");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "queryRows builds its path via the shared tablePath() helper");
assert.match(method, /\/rows\/query\$\{query\(\{\s*schema_name:\s*schemaName\s*\}\)\}/, "queryRows appends /rows/query plus the serialized schema_name query param");
assert.match(method, /"POST"/, "queryRows issues POST");
assert.match(method, /\[200\]/, "queryRows expects 200");

assert.ok(packageJson.scripts["test:tables-query-rows"], "package.json registers test:tables-query-rows");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-query-rows"),
  "test:tables runs test:tables-query-rows"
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
