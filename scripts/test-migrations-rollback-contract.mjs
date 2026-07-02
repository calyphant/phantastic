import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#rollback: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}rollback\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#rollback is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}rollback\(/);

assert.match(method, /this\.client\.request</, "rollback routes through this.client.request");
assert.ok(method.includes("`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/rollback`"), "rollback builds its path exactly as `${MIGRATIONS_BASE}/${connectionId}/${migrationId}/rollback`");
assert.match(method, /method:\s*"POST"/, "rollback issues POST");
assert.doesNotMatch(method, /expectedStatuses:\s*\[/, "rollback does not override expectedStatuses, so it defaults to [200]");
assert.doesNotMatch(method, /\bbody\b/, "rollback sends no request body");
assert.match(method, /token,\s*auth:\s*true/, "rollback forwards token and sets auth: true");

assert.ok(packageJson.scripts["test:migrations-rollback"], "package.json registers test:migrations-rollback");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-rollback"),
  "test:migrations runs test:migrations-rollback"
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

