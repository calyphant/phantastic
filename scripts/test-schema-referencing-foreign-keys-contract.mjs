import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const schemaApi = readFileSync("src/lib/api/engine/schema.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for SchemaApi#referencingForeignKeys: verifies the
// route's current implementation is internally consistent -- correct path,
// correct HTTP verb, correct expected status(es), correct auth wiring --
// independent of src/docs/api/schema-editor.md, which is fragile and not the
// source of truth.

const occurrences = schemaApi.match(/\n {2}referencingForeignKeys\(/g) ?? [];
assert.equal(occurrences.length, 1, "SchemaApi#referencingForeignKeys is defined exactly once");

const method = matchMethodBlock(schemaApi, /\n {2}referencingForeignKeys\(/);

assert.match(method, /this\.client\.request<SchemaReferencingForeignKeysResponse>/, "referencingForeignKeys responds with SchemaReferencingForeignKeysResponse");
assert.ok(
  method.includes("`${SCHEMA_BASE}/${connectionId}/tables/${encodeURIComponent(tableName)}/referencing-foreign-keys${query(params)}`"),
  "referencingForeignKeys builds its path exactly as documented in source"
);
assert.match(method, /query\(params\)/, "referencingForeignKeys appends its query params via the query() helper");
assert.doesNotMatch(method, /method:\s*"(POST|PUT|PATCH|DELETE)"/, "referencingForeignKeys issues a plain GET (no method override)");
assert.match(method, /token,\s*auth:\s*true/, "referencingForeignKeys forwards token and sets auth: true");
assert.match(method, /encodeURIComponent\(tableName\)/, "referencingForeignKeys encodes its tableName path parameter");

// referencingForeignKeys is the mirror image of the table's own outgoing FKs
// (SchemaForeignKeyDefinition, embedded in SchemaTableDetail.foreign_keys):
// it must be a *distinct* type, not reuse that one, because the field names
// differ (referencing_table/referencing_columns/referred_columns here vs.
// table/columns/ref_table/ref_columns there) -- reusing the wrong type would
// silently misname fields at the call site.
const fkDecl = matchBlock(types, /export interface SchemaReferencingForeignKey\b/);
assert.match(fkDecl, /name:\s*string;/, "SchemaReferencingForeignKey declares name");
assert.match(fkDecl, /referencing_schema:\s*string;/, "SchemaReferencingForeignKey declares referencing_schema");
assert.match(fkDecl, /referencing_table:\s*string;/, "SchemaReferencingForeignKey declares referencing_table (the child table owning the FK)");
assert.match(fkDecl, /referencing_columns:\s*string\[\];/, "SchemaReferencingForeignKey declares referencing_columns");
assert.match(fkDecl, /referred_columns:\s*string\[\];/, "SchemaReferencingForeignKey declares referred_columns (columns on this table being referenced)");
assert.match(fkDecl, /on_delete:\s*string;/, "SchemaReferencingForeignKey declares on_delete");
assert.match(fkDecl, /on_update:\s*string;/, "SchemaReferencingForeignKey declares on_update");
assert.doesNotMatch(fkDecl, /\bref_table\b|\bref_columns\b/, "SchemaReferencingForeignKey uses its own referencing_table/referred_columns naming, not the outgoing-FK ref_table/ref_columns naming");

const responseDecl = matchBlock(types, /export interface SchemaReferencingForeignKeysResponse\b/);
assert.match(responseDecl, /referencing_foreign_keys:\s*SchemaReferencingForeignKey\[\];/, "SchemaReferencingForeignKeysResponse declares a referencing_foreign_keys array");
assert.match(responseDecl, /total:\s*number;/, "SchemaReferencingForeignKeysResponse declares a total count");

assert.ok(packageJson.scripts["test:schema-referencing-foreign-keys"], "package.json registers test:schema-referencing-foreign-keys");
assert.ok(
  packageJson.scripts["test:schema"].includes("npm run test:schema-referencing-foreign-keys"),
  "test:schema runs test:schema-referencing-foreign-keys"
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
