import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/ai.md");
const aiApi = read("src/lib/api/ai/ai.ts");
const types = read("src/lib/api/types.ts");
const stream = read("src/lib/api/ai/stream.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include "${needle}"`);
}

// Tests verifying:
// 1. Route exists in docs (heading, status codes)
assertIncludes(docs, "## POST /{connection_id}/schema-change", "docs");
assertIncludes(docs, "Register a server-compiled schema change", "schema-change route description");
assertIncludes(docs, "Bearer token required", "auth required");
assertIncludes(docs, "`action`", "action field");
assertIncludes(docs, "`schema_name`", "schema_name field");
assertIncludes(docs, "`table_name`", "table_name field");
assertIncludes(docs, "`column`", "column field");
assertIncludes(docs, "`index`", "index field");
assertIncludes(docs, "`constraint`", "constraint field");
assertIncludes(docs, "`policy`", "policy field");
assertIncludes(docs, "`dry_run`", "dry_run field");
assertIncludes(docs, "`apply_mode`", "apply_mode field");
assertIncludes(docs, "`base_schema_epoch`", "base_schema_epoch field");
assertIncludes(docs, "`confirmed`", "confirmed field");
assertIncludes(docs, "`confirm_token`", "confirm_token field");
assertIncludes(docs, "| `200` | Schema change registered or dry-run returned |", "status 200 code");
assertIncludes(docs, "| `403` | Connection not in workspace |", "status 403 code");
assertIncludes(docs, "| `422` | Missing required field", "status 422 code");
assertIncludes(docs, "`add_column`", "add_column action");
assertIncludes(docs, "`create_index`", "create_index action");
assertIncludes(docs, "`add_unique_constraint`", "add_unique_constraint action");
assertIncludes(docs, "`create_policy`", "create_policy action");
assertIncludes(docs, '"sql":', "sql response field");
assertIncludes(docs, '"dry_run": true', "dry_run response");

// 2. Request types exist in types.ts
assertIncludes(types, "export interface AiSchemaChangeRequest", "AiSchemaChangeRequest type");
assertIncludes(types, "action: AiSchemaChangeAction", "action field");
assertIncludes(types, "export type AiSchemaChangeAction =", "AiSchemaChangeAction type");

// 3. Response types exist in types.ts
assertIncludes(types, "export interface AiSchemaChangeDryRunResponse", "AiSchemaChangeDryRunResponse type");
assertIncludes(types, "export type AiSchemaChangeResponse =", "AiSchemaChangeResponse type");

// 4. Method exists in AiApi
assertIncludes(aiApi, "schemaChange(", "schemaChange method");

// 5. URL path is correct
assertIncludes(aiApi, "/schema-change", "schema-change path");

// 6. HTTP method is correct
assertIncludes(aiApi, "method: \"POST\"", "POST method");

// 7. Request sub-types exist
assertIncludes(types, "export interface AiSchemaChangeColumn", "AiSchemaChangeColumn type");
assertIncludes(types, "export interface AiSchemaChangeIndex", "AiSchemaChangeIndex type");
assertIncludes(types, "export interface AiSchemaChangeConstraint", "AiSchemaChangeConstraint type");
assertIncludes(types, "export interface AiSchemaChangePolicy", "AiSchemaChangePolicy type");

console.log("AI schema-change contract is aligned.");