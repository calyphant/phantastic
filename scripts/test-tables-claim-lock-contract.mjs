import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#claimLock: verifies the route's current
// implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}claimLock\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#claimLock is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}claimLock\(/);

assert.match(method, /pkValue:\s*string \| number \| boolean/, "claimLock accepts a pkValue of string | number | boolean");
assert.match(method, /params:\s*TableLockParams\s*=\s*\{\}/, "claimLock defaults params to an empty object");
assert.match(method, /this\.request<TableLockResponse>\(/, "claimLock routes through the shared request() helper and returns a TableLockResponse");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "claimLock builds its path via the shared tablePath() helper");
assert.match(method, /\/rows\/\$\{encodeURIComponent\(String\(pkValue\)\)\}\/lock\$\{query\(params\)\}/, "claimLock encodes pkValue and appends /lock plus the serialized params");
assert.match(method, /"POST"/, "claimLock issues POST");
assert.match(method, /undefined,\s*\n\s*\[200\]/, "claimLock sends no request body and expects 200 (both the claimed and conflict shapes are 200s)");

assert.ok(packageJson.scripts["test:tables-claim-lock"], "package.json registers test:tables-claim-lock");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-claim-lock"),
  "test:tables runs test:tables-claim-lock"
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
