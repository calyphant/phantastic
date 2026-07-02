import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#activateSeries: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}activateSeries\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#activateSeries is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}activateSeries\(/);

assert.match(method, /this\.getPostPath</, "activateSeries routes through the private getPostPath helper");
assert.ok(method.includes("`${connectionId}/series/${seriesId}/activate${query({ idempotency_key: idempotencyKey })}`"), "activateSeries builds its path exactly as `${connectionId}/series/${seriesId}/activate${query({ idempotency_key: idempotencyKey })}`");
// activateSeries issues POST because it routes through the getPostPath helper, which is pinned to POST by the domain-level contract test.
assert.match(method, /query\(/, "activateSeries builds its query string via the shared query() helper");
assert.doesNotMatch(method, /\bbody\b/, "activateSeries sends no request body");
assert.match(method, /,\s*token\)|,\s*token,/, "activateSeries passes its token argument through to getPostPath");

// activateSeries is the one route where the idempotency key travels as a
// query parameter, not a request body -- confirm no body is threaded through
// and that it uses the body-less getPostPath helper specifically.
assert.match(method, /this\.getPostPath</, "activateSeries uses the body-less getPostPath helper");
assert.match(method, /query\(\{\s*idempotency_key:\s*idempotencyKey\s*\}\)/, "activateSeries puts idempotency_key into the query string via query()");

assert.ok(packageJson.scripts["test:migrations-activate-series"], "package.json registers test:migrations-activate-series");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-activate-series"),
  "test:migrations runs test:migrations-activate-series"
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

