import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#revoke: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct request type -- independent of src/docs/api/schema-editor.md,
// which is fragile and not the source of truth.

const occurrences = schemaApi.match(/\n {2}revoke\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#revoke is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}revoke\(/);

assert.match(method, /body: SchemaRevokeRequest/, "revoke takes a SchemaRevokeRequest body");
assert.match(method, /this\.mutate\(/, "revoke routes through the shared mutate() helper");
assert.ok(method.includes("`${connectionId}/grants`"), "revoke builds its mutate() path exactly as documented in source");
assert.match(method, /"DELETE"/, "revoke issues DELETE via mutate()");

// SchemaRevokeRequest's shape: table/grantee/privilege are required,
// schema_name is optional -- unlike SchemaGrantRequest, it has no
// with_grant_option (that only makes sense when granting, not revoking).
const requestDecl = matchBlock(types, /export interface SchemaRevokeRequest\b/);
assert.match(requestDecl, /extends SchemaApplyModeRequest/, "SchemaRevokeRequest extends SchemaApplyModeRequest");
assert.match(requestDecl, /table:\s*string;/, "SchemaRevokeRequest requires table");
assert.match(requestDecl, /grantee:\s*string;/, "SchemaRevokeRequest requires grantee");
assert.match(requestDecl, /privilege:\s*SchemaGrantPrivilege;/, "SchemaRevokeRequest requires a typed privilege (shared SchemaGrantPrivilege union)");
assert.match(requestDecl, /schema_name\?:\s*string;/, "SchemaRevokeRequest declares schema_name as optional");
assert.doesNotMatch(requestDecl, /with_grant_option/, "SchemaRevokeRequest has no with_grant_option -- that field only applies when granting");

assert.ok(packageJson.scripts["test:schema-revoke"], "package.json registers test:schema-revoke");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-revoke"),
  "test:schema runs test:schema-revoke"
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

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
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
