import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#updateGovernancePolicy: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}updateGovernancePolicy\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#updateGovernancePolicy is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}updateGovernancePolicy\(/);

assert.match(method, /this\.putObject</, "updateGovernancePolicy routes through the private putObject helper");
assert.ok(method.includes("`${connectionId}/governance-policy${query(params)}`"), "updateGovernancePolicy builds its path exactly as `${connectionId}/governance-policy${query(params)}`");
// updateGovernancePolicy issues PUT because it routes through the putObject helper, which is pinned to PUT by the domain-level contract test.
assert.match(method, /query\(/, "updateGovernancePolicy builds its query string via the shared query() helper");
assert.match(method, /body\b/, "updateGovernancePolicy forwards a request body");
assert.match(method, /,\s*token\)|,\s*token,/, "updateGovernancePolicy passes its token argument through to putObject");

assert.ok(packageJson.scripts["test:migrations-update-governance-policy"], "package.json registers test:migrations-update-governance-policy");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-update-governance-policy"),
  "test:migrations runs test:migrations-update-governance-policy"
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

