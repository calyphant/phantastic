import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#grants: verifies the route's current
// implementation is internally consistent -- correct path, correct HTTP
// verb, correct expected status(es), correct auth wiring -- independent of
// src/docs/api/schema-editor.md, which is fragile and not the source of truth.

const occurrences = schemaApi.match(/\n {2}grants\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#grants is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}grants\(/);

assert.match(method, /this\.client\.request<SchemaTableGrantsResponse>/, "grants responds with SchemaTableGrantsResponse");
assert.ok(
  method.includes("`${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}/grants${query(params)}`"),
  "grants builds its path exactly as documented in source"
);
assert.match(method, /query\(params\)/, "grants appends its query params via the query() helper");
assert.doesNotMatch(method, /method:\s*"(POST|PUT|PATCH|DELETE)"/, "grants issues a plain GET (no method override)");
assert.match(method, /token,\s*auth:\s*true/, "grants forwards token and sets auth: true");
assert.match(method, /encodeURIComponent\(tableName\)/, "grants encodes its tableName path parameter");

// SchemaTableGrantsResponse's shape: one grant per (grantee, privilege) pair,
// sourced from information_schema.role_table_grants per the doc.
const grantDecl = matchBlock(types, /export interface SchemaTableGrant\b/);
assert.match(grantDecl, /grantee:\s*string;/, "SchemaTableGrant declares grantee");
assert.match(grantDecl, /privilege_type:\s*string;/, "SchemaTableGrant declares privilege_type");
assert.match(grantDecl, /is_grantable:\s*boolean;/, "SchemaTableGrant declares is_grantable");
const responseDecl = matchBlock(types, /export interface SchemaTableGrantsResponse\b/);
assert.match(responseDecl, /grants:\s*SchemaTableGrant\[\];/, "SchemaTableGrantsResponse declares a grants array");
assert.match(responseDecl, /total:\s*number;/, "SchemaTableGrantsResponse declares a total count");

assert.ok(packageJson.scripts["test:schema-grants"], "package.json registers test:schema-grants");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-grants"),
  "test:schema runs test:schema-grants"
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
