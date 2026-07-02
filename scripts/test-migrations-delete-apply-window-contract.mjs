import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#deleteApplyWindow: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}deleteApplyWindow\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#deleteApplyWindow is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}deleteApplyWindow\(/);

assert.match(method, /this\.client\.request</, "deleteApplyWindow routes through this.client.request");
assert.ok(method.includes("`${MIGRATIONS_BASE}/${connectionId}/apply-windows/${windowId}`"), "deleteApplyWindow builds its path exactly as `${MIGRATIONS_BASE}/${connectionId}/apply-windows/${windowId}`");
assert.match(method, /method:\s*"DELETE"/, "deleteApplyWindow issues DELETE");
assert.doesNotMatch(method, /expectedStatuses:\s*\[/, "deleteApplyWindow does not override expectedStatuses, so it defaults to [200]");
assert.match(method, /body\b/, "deleteApplyWindow forwards a request body");
assert.match(method, /token,\s*auth:\s*true/, "deleteApplyWindow forwards token and sets auth: true");

// The backend for this route returns 200 with a {id, deleted} body, not a
// bare 204 -- confirm the implementation does NOT use the [204]-no-body
// pattern used by the core delete() route, and that it sends a body.
assert.doesNotMatch(method, /expectedStatuses:\s*\[204\]/, "deleteApplyWindow does not expect a bare 204 (the route returns 200 with a body)");
assert.match(method, /method:\s*"DELETE",\s*body/, "deleteApplyWindow sends a DELETE with a request body");

assert.ok(packageJson.scripts["test:migrations-delete-apply-window"], "package.json registers test:migrations-delete-apply-window");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-delete-apply-window"),
  "test:migrations runs test:migrations-delete-apply-window"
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

