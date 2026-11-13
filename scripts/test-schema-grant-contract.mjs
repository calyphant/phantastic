import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#grant: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct request type -- independent of src/docs/api/schema-editor.md,
// which is fragile and not the source of truth.

const occurrences = schemaApi.match(/\n {2}grant\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#grant is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}grant\(/);

assert.match(method, /body: SchemaGrantRequest/, "grant takes a SchemaGrantRequest body");
assert.match(method, /this\.mutate\(/, "grant routes through the shared mutate() helper");
assert.ok(method.includes("`${connectionId}/grants`"), "grant builds its mutate() path exactly as documented in source");
assert.match(method, /"POST"/, "grant issues POST via mutate()");

// grant and revoke share the same /{connection_id}/grants path -- distinguished
// only by HTTP verb (POST vs DELETE), like every other create/drop pair in
// this domain that shares a base path.
const revokeMethod = matchMethodBlock(schemaApi, /\n {2}revoke\(/);
assert.equal(
  method.match(/`\$\{connectionId\}\/grants`/)?.[0],
  revokeMethod.match(/`\$\{connectionId\}\/grants`/)?.[0],
  "grant and revoke target the same /grants path"
);
assert.match(revokeMethod, /"DELETE"/, "revoke issues DELETE via mutate() (grant issues POST to the same path)");

// SchemaGrantRequest's shape: table/grantee/privilege are required,
// with_grant_option/schema_name are optional, and it extends
// SchemaApplyModeRequest for dry_run/confirm/migration-label support.
const requestDecl = matchBlock(types, /export interface SchemaGrantRequest\b/);
assert.match(requestDecl, /extends SchemaApplyModeRequest/, "SchemaGrantRequest extends SchemaApplyModeRequest");
assert.match(requestDecl, /table:\s*string;/, "SchemaGrantRequest requires table");
assert.match(requestDecl, /grantee:\s*string;/, "SchemaGrantRequest requires grantee");
assert.match(requestDecl, /privilege:\s*SchemaGrantPrivilege;/, "SchemaGrantRequest requires a typed privilege");
assert.match(requestDecl, /with_grant_option\?:\s*boolean;/, "SchemaGrantRequest declares with_grant_option as optional");
assert.match(requestDecl, /schema_name\?:\s*string;/, "SchemaGrantRequest declares schema_name as optional");

// SchemaGrantPrivilege must cover every table-level privilege the docs list,
// including ALL (which the backend treats as security_sensitive risk).
const privilegeDecl = matchDeclaration(types, /export type SchemaGrantPrivilege =/);
for (const privilege of ["SELECT", "INSERT", "UPDATE", "DELETE", "TRUNCATE", "REFERENCES", "TRIGGER", "ALL"]) {
  assert.match(privilegeDecl, new RegExp(`"${privilege}"`), `SchemaGrantPrivilege includes "${privilege}"`);
}

assert.ok(packageJson.scripts["test:schema-grant"], "package.json registers test:schema-grant");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-grant"),
  "test:schema runs test:schema-grant"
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

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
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
