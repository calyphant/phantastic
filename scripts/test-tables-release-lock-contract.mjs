import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for TablesApi#releaseLock: verifies the route's
// current implementation is internally consistent, independent of
// src/docs/api/tables.md, which is fragile and not the source of truth.

const occurrences = tablesApi.match(/\n {2}releaseLock\(/g) ?? [];
assert.equal(occurrences.length, 1, "TablesApi#releaseLock is defined exactly once");

const method = matchMethodBlock(tablesApi, /\n {2}releaseLock\(/);

assert.match(method, /pkValue:\s*string \| number \| boolean/, "releaseLock accepts a pkValue of string | number | boolean");
assert.match(method, /params:\s*TableLockParams\s*=\s*\{\}/, "releaseLock defaults params to an empty object");
assert.match(method, /this\.request<TableReleaseLockResponse>\(/, "releaseLock routes through the shared request() helper and returns a TableReleaseLockResponse");
assert.match(method, /this\.tablePath\(connectionId,\s*tableName\)/, "releaseLock builds its path via the shared tablePath() helper");
assert.match(method, /\/rows\/\$\{encodeURIComponent\(String\(pkValue\)\)\}\/lock\$\{query\(params\)\}/, "releaseLock encodes pkValue and appends /lock plus the serialized params -- the identical path claimLock uses, distinguished only by HTTP verb");
assert.match(method, /"DELETE"/, "releaseLock issues DELETE");
assert.match(method, /undefined,\s*\n\s*\[200\]/, "releaseLock sends no request body and expects 200");

// releaseLock and claimLock must hit the exact same URL template (server
// disambiguates by verb) -- catches path drift between the two lock routes.
const claimMethod = matchMethodBlock(tablesApi, /\n {2}claimLock\(/);
const releasePathMatch = method.match(/`\$\{this\.tablePath\([^`]*`/);
const claimPathMatch = claimMethod.match(/`\$\{this\.tablePath\([^`]*`/);
assert.ok(releasePathMatch && claimPathMatch, "sanity: extracted path templates from both releaseLock and claimLock");
assert.equal(releasePathMatch[0], claimPathMatch[0], "releaseLock targets the same URL template as claimLock");

assert.ok(packageJson.scripts["test:tables-release-lock"], "package.json registers test:tables-release-lock");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-release-lock"),
  "test:tables runs test:tables-release-lock"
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
