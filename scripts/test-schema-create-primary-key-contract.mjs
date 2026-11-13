import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#createPrimaryKey: verifies the route's
// current implementation is internally consistent -- correct path, correct
// HTTP verb, correct request type -- independent of src/docs/api/schema-editor.md,
// which is fragile and not the source of truth. Per that doc, there is
// deliberately no dropPrimaryKey/"drop pk" route: dropping a PK reuses the
// existing generic dropConstraint(), so this contract also guards against a
// redundant drop route being added.

const occurrences = schemaApi.match(/\n {2}createPrimaryKey\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#createPrimaryKey is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}createPrimaryKey\(/);

assert.match(method, /body: SchemaAddPrimaryKeyRequest/, "createPrimaryKey takes a SchemaAddPrimaryKeyRequest body");
assert.match(method, /this\.mutate\(/, "createPrimaryKey routes through the shared mutate() helper");
assert.ok(method.includes("`${connectionId}/constraints/pk`"), "createPrimaryKey builds its mutate() path exactly as documented in source");
assert.match(method, /"POST"/, "createPrimaryKey issues POST via mutate()");

// SchemaAddPrimaryKeyRequest's shape: table/name/columns are required
// (composite/multi-column PKs are supported via a columns array, not a
// single column field), schema_name is optional, and it extends
// SchemaApplyModeRequest for dry_run/confirm/migration-label support.
const requestDecl = matchBlock(types, /export interface SchemaAddPrimaryKeyRequest\b/);
assert.match(requestDecl, /extends SchemaApplyModeRequest/, "SchemaAddPrimaryKeyRequest extends SchemaApplyModeRequest");
assert.match(requestDecl, /table:\s*string;/, "SchemaAddPrimaryKeyRequest requires table");
assert.match(requestDecl, /name:\s*string;/, "SchemaAddPrimaryKeyRequest requires name");
assert.match(requestDecl, /columns:\s*string\[\];/, "SchemaAddPrimaryKeyRequest requires columns as a plain (non-optional) array, supporting composite keys");
assert.match(requestDecl, /schema_name\?:\s*string;/, "SchemaAddPrimaryKeyRequest declares schema_name as optional");

// No dedicated drop-primary-key route exists -- dropConstraint() is reused
// for that, per the doc's explicit note that there's no separate endpoint.
assert.doesNotMatch(schemaApi, /\n {2}dropPrimaryKey\(/, "no dropPrimaryKey() route exists -- dropping a PK reuses the generic dropConstraint()");

assert.ok(packageJson.scripts["test:schema-create-primary-key"], "package.json registers test:schema-create-primary-key");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-create-primary-key"),
  "test:schema runs test:schema-create-primary-key"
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
