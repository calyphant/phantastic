import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for AiApi#registerSqlMigration: verifies the method
// issues the right HTTP verb, hits the /{connection_id}/sql/migration route
// with the connection id percent-encoded, and forwards the body --
// independent of how ai.md words it.

const method = matchMethodBlock(aiApi, /\n  registerSqlMigration\(/);

assert.match(method, /connectionId: string/, "registerSqlMigration takes a connectionId param");
assert.match(
  method,
  /body: AiRegisterSqlMigrationRequest/,
  "registerSqlMigration takes an AiRegisterSqlMigrationRequest body"
);
assert.match(
  method,
  /this\.client\.request<AiRegisterSqlMigrationResponse>\(/,
  "registerSqlMigration delegates to client.request()"
);
assert.ok(
  method.includes("`${AI_BASE}/${encodeURIComponent(connectionId)}/sql/migration`"),
  "registerSqlMigration uses the expected path template with the connection id percent-encoded"
);
assert.match(method, /method:\s*"POST"/, "registerSqlMigration issues POST");
assert.match(method, /body,/, "registerSqlMigration forwards the request body");
assert.match(method, /auth:\s*true/, "registerSqlMigration requires authentication");
assert.match(method, /expectedStatuses:\s*\[200\]/, "registerSqlMigration only treats 200 as success");

assert.ok(
  packageJson.scripts["test:ai-register-sql-migration"],
  "package.json registers test:ai-register-sql-migration"
);
assert.ok(packageJson.scripts["test:ai"], "package.json includes aggregate test:ai script");
assert.ok(
  packageJson.scripts["test:ai"].includes("npm run test:ai-register-sql-migration"),
  "test:ai runs test:ai-register-sql-migration"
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
