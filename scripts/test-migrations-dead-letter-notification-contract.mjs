import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for MigrationsApi#deadLetterNotification: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct expected status(es), correct auth wiring -- independent
// of src/docs/api/migrations.md, which is fragile and not the source of truth.

const occurrences = migrationsApi.match(/\n {2}deadLetterNotification\(/g) ?? [];
assert.equal(occurrences.length, 1, "MigrationsApi#deadLetterNotification is defined exactly once");

const method = matchMethodBlock(migrationsApi, /\n {2}deadLetterNotification\(/);

assert.match(method, /this\.postObject</, "deadLetterNotification routes through the private postObject helper");
assert.ok(method.includes("`${connectionId}/notifications/${notificationId}/dead-letter`"), "deadLetterNotification builds its path exactly as `${connectionId}/notifications/${notificationId}/dead-letter`");
// deadLetterNotification issues POST because it routes through the postObject helper, which is pinned to POST by the domain-level contract test.
assert.doesNotMatch(method, /\[\d+\]\s*\)\s*;\s*\n\s*\}/, "deadLetterNotification calls postObject without a trailing status-override argument, so it defaults to [200]");
assert.match(method, /body\b/, "deadLetterNotification forwards a request body");
assert.match(method, /,\s*token\)|,\s*token,/, "deadLetterNotification passes its token argument through to postObject");

assert.ok(packageJson.scripts["test:migrations-dead-letter-notification"], "package.json registers test:migrations-dead-letter-notification");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-dead-letter-notification"),
  "test:migrations runs test:migrations-dead-letter-notification"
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

