import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#renewLock: verifies the route's current
// implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}renewLock\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#renewLock is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}renewLock\(/);

assert.match(method, /pkValue:\s*string \| number \| boolean/, "renewLock accepts a pkValue of string | number | boolean");
assert.match(method, /params:\s*TableLockParams\s*=\s*\{\}/, "renewLock defaults params to an empty object");
assert.match(method, /this\.request<TableRenewLockResponse>\(/, "renewLock routes through the shared request() helper and returns a TableRenewLockResponse");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "renewLock builds its path via the shared tablePath() helper");
assert.match(method, /\/rows\/\$\{encodeURIComponent\(String\(pkValue\)\)\}\/lock\$\{query\(params\)\}/, "renewLock encodes pkValue and appends /lock plus the serialized params -- the identical path claim/release use, distinguished by verb");
assert.match(method, /"PUT"/, "renewLock issues PUT (the heartbeat verb -- distinct from claimLock's POST and releaseLock's DELETE)");
assert.match(method, /undefined,\s*\n\s*\[200\]/, "renewLock sends no request body and expects 200");

assert.ok(packageJson.scripts["test:tables-renew-lock"], "package.json registers test:tables-renew-lock");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-renew-lock"),
  "test:tables runs test:tables-renew-lock"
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
