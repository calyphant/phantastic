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
assertIncludes(docs, "## POST /{connection_id}/sql/migration", "docs");
assertIncludes(docs, "Register accepted AI-generated SQL as a migration record", "sql/migration route description");
assertIncludes(docs, "Bearer token required", "auth required");
assertIncludes(docs, '"label":', "label field");
assertIncludes(docs, '"sql":', "sql field");
assertIncludes(docs, '"down_sql":', "down_sql field");
assertIncludes(docs, '"advisory_conflict_explanation":', "advisory_conflict_explanation field");
assertIncludes(docs, "| `200` | Migration registered |", "status 200 code");
assertIncludes(docs, "| `400` | SQL validation failure", "status 400 code");
assertIncludes(docs, "| `403` | Insufficient privileges", "status 403 code");
assertIncludes(docs, "| `404` | Connection not found |", "status 404 code");
assertIncludes(docs, '"migration_id":', "migration_id field");
assertIncludes(docs, '"version":', "version field");
assertIncludes(docs, '"generated_by":', "generated_by field");
assertIncludes(docs, '"syntax_valid":', "syntax_valid field");
assertIncludes(docs, '"has_conflict":', "has_conflict field");
assertIncludes(docs, '"conflict_report":', "conflict_report field");
assertIncludes(docs, '"advisory_only":', "advisory_only field");
assertIncludes(docs, '"parser_fallback_objects":', "parser_fallback_objects field");
assertIncludes(docs, '"parent_id":', "parent_id field");
assertIncludes(docs, '"series_id":', "series_id field");

// 2. Request types exist in types.ts
assertIncludes(types, "export interface AiRegisterSqlMigrationRequest", "AiRegisterSqlMigrationRequest type");
assertIncludes(types, "label: string", "label field");
assertIncludes(types, "sql: string", "sql field");
assertIncludes(types, "down_sql?: string", "down_sql field");
assertIncludes(types, "advisory_conflict_explanation?: string", "advisory_conflict_explanation field");

// 3. Response types exist in types.ts
assertIncludes(types, "export interface AiRegisterSqlMigrationResponse", "AiRegisterSqlMigrationResponse type");
assertIncludes(types, "migration_id: string", "migration_id field");
assertIncludes(types, "version: string", "version field");
assertIncludes(types, 'generated_by: "ai"', "generated_by field");
assertIncludes(types, "syntax_valid: boolean | null", "syntax_valid field");
assertIncludes(types, "has_conflict: boolean", "has_conflict field");
assertIncludes(types, "conflict_report: Record<string, unknown> | null", "conflict_report field");
assertIncludes(types, "advisory_only: true", "advisory_only field");
assertIncludes(types, "parser_fallback_objects: AiParserFallbackObject[]", "parser_fallback_objects field");
assertIncludes(types, "parent_id: string | null", "parent_id field");
assertIncludes(types, "series_id: string", "series_id field");

// 4. Method exists in AiApi
assertIncludes(aiApi, "registerSqlMigration(", "registerSqlMigration method");

// 5. URL path is correct
assertIncludes(aiApi, "/sql/migration", "sql/migration path");

// 6. HTTP method is correct
assertIncludes(aiApi, "method: \"POST\"", "POST method");

// 7. Parser fallback objects type
assertIncludes(types, "export interface AiParserFallbackObject", "AiParserFallbackObject type");
assertIncludes(types, "type: string", "type field");
assertIncludes(types, "name: string", "name field");
assertIncludes(types, "table?: string", "table field");

console.log("AI register-sql-migration contract is aligned.");