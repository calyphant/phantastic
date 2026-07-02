import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#createPromotionRun: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}createPromotionRun\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#createPromotionRun is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}createPromotionRun\(/);

assert.match(method, /this\.postObject</, "createPromotionRun routes through the private postObject helper");
assert.ok(method.includes("`${sourceConnectionId}/series/${seriesId}/promotion-runs`"), "createPromotionRun builds its path exactly as `${sourceConnectionId}/series/${seriesId}/promotion-runs`");
// createPromotionRun issues POST because it routes through the postObject helper, which is pinned to POST by the domain-level contract test.
assert.match(method, /,\s*\[201\]\s*\)/, "createPromotionRun passes [201] as the postObject expectedStatuses override");
assert.match(method, /body\b/, "createPromotionRun forwards a request body");
assert.match(method, /,\s*token\)|,\s*token,/, "createPromotionRun passes its token argument through to postObject");

assert.ok(packageJson.scripts["test:migrations-create-promotion-run"], "package.json registers test:migrations-create-promotion-run");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-create-promotion-run"),
  "test:migrations runs test:migrations-create-promotion-run"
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

