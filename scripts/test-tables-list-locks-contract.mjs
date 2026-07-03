import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#listLocks: verifies the route's current
// implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}listLocks\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#listLocks is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}listLocks\(/);

assert.match(method, /schemaName\?:\s*string/, "listLocks accepts an optional schemaName");
assert.match(method, /this\.request<TableListLocksResponse>\(/, "listLocks routes through the shared request() helper and returns a TableListLocksResponse");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "listLocks builds its path via the shared tablePath() helper");
assert.match(method, /\/locks\$\{query\(\{\s*schema_name:\s*schemaName\s*\}\)\}/, "listLocks appends /locks plus the serialized schema_name query param");
assert.match(method, /"GET"/, "listLocks issues GET");
assert.match(method, /undefined,\s*\n\s*\[200\]/, "listLocks sends no request body and expects 200");

assert.ok(packageJson.scripts["test:tables-list-locks"], "package.json registers test:tables-list-locks");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-list-locks"),
  "test:tables runs test:tables-list-locks"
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
