import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#list: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}list\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#list is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}list\(/);

assert.match(method, /this\.client\.request</, "list routes through this.client.request");
assert.ok(method.includes("`${MIGRATIONS_BASE}/${connectionId}${query(params)}`"), "list builds its path exactly as `${MIGRATIONS_BASE}/${connectionId}${query(params)}`");
assert.doesNotMatch(method, /method:\s*"(POST|PATCH|PUT|DELETE)"/, "list issues GET (no explicit method override)");
assert.doesNotMatch(method, /expectedStatuses:\s*\[/, "list does not override expectedStatuses, so it defaults to [200]");
assert.match(method, /query\(/, "list builds its query string via the shared query() helper");
assert.doesNotMatch(method, /\bbody\b/, "list sends no request body");
assert.match(method, /token,\s*auth:\s*true/, "list forwards token and sets auth: true");

assert.ok(packageJson.scripts["test:migrations-list"], "package.json registers test:migrations-list");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-list"),
  "test:migrations runs test:migrations-list"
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

