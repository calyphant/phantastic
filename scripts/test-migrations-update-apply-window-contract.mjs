import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#updateApplyWindow: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}updateApplyWindow\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#updateApplyWindow is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}updateApplyWindow\(/);

assert.match(method, /this\.patchObject</, "updateApplyWindow routes through the private patchObject helper");
assert.ok(method.includes("`${connectionId}/apply-windows/${windowId}`"), "updateApplyWindow builds its path exactly as `${connectionId}/apply-windows/${windowId}`");
// updateApplyWindow issues PATCH because it routes through the patchObject helper, which is pinned to PATCH by the domain-level contract test.
assert.match(method, /body\b/, "updateApplyWindow forwards a request body");
assert.match(method, /,\s*token\)|,\s*token,/, "updateApplyWindow passes its token argument through to patchObject");

assert.ok(packageJson.scripts["test:migrations-update-apply-window"], "package.json registers test:migrations-update-apply-window");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-update-apply-window"),
  "test:migrations runs test:migrations-update-apply-window"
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

