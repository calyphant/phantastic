import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const aiDoc = readFileSync("src/docs/api/ai.md", "utf8");
const aiApi = readFileSync("src/lib/api/ai/ai.ts", "utf8");
const stream = readFileSync("src/lib/api/ai/stream.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const errors = readFileSync("src/lib/api/errors.ts", "utf8");
const client = readFileSync("src/lib/api/client.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

for (const route of [
  "GET /status",
  "GET /quota",
  "POST /{connection_id}/sql",
  "POST /{connection_id}/explain",
  "POST /{connection_id}/optimize",
  "POST /{connection_id}/task",
  "POST /{connection_id}/schema-change",
  "POST /{connection_id}/sql/migration",
]) {
  assert.ok(aiDoc.includes(`## ${route}`), `doc includes ${route}`);
}

for (const declaration of [
  "export interface AiStatusResponse",
  "export interface AiQuotaResponse",
  "export interface AiGenerateSqlRequest",
  "export interface AiOptimizeRequest",
  "export interface AiOptimizeResponse",
  "export interface AiTaskRequest",
  "export interface AiTaskResponse",
  "export interface AiSchemaChangeRequest",
  "export interface AiRegisterSqlMigrationRequest",
  "export interface AiRegisterSqlMigrationResponse",
  "export type AiStreamEvent",
  "export type AiFailureType",
]) {
  assert.ok(types.includes(declaration), `types include ${declaration}`);
}

for (const value of [
  "query_explain",
  "query_optimize",
  "table_explain",
  "schema_assist",
  "result_analyze",
  "error_fix",
  "read_only_assistant",
  "add_column",
  "create_index",
  "add_unique_constraint",
  "create_policy",
]) {
  assert.ok(types.includes(`"${value}"`), `AI types include ${value}`);
}

const classBlock = matchBlock(aiApi, /export class AiApi \{/);
for (const method of [
  "status(",
  "quota(",
  "generateSqlStream(",
  "explainStream(",
  "taskStream(",
  "optimize(",
  "task(",
  "schemaChange(",
  "registerSqlMigration(",
  "classifyFailure(",
]) {
  assert.ok(classBlock.includes(method), `AiApi includes ${method}`);
}
for (const path of [
  "`${AI_BASE}/status`",
  "`${AI_BASE}/quota`",
  "/sql",
  "/explain",
  "/optimize",
  "/task",
  "/schema-change",
  "/sql/migration",
]) {
  assert.ok(aiApi.includes(path), `AiApi includes path ${path}`);
}
assert.match(aiApi, /auth: false/);
assert.match(aiApi, /auth: true/);
assert.match(aiApi, /Authorization/);
assert.match(aiApi, /text\/event-stream/);
assert.match(aiApi, /schema_cache_not_ready/);
assert.match(aiApi, /quota_exhausted/);
assert.match(aiApi, /upstream_ai_error/);
assert.match(aiApi, /ai_unavailable/);
assert.match(aiApi, /read_only_assistant/);
assert.match(aiApi, /allow_execution/);
assert.match(aiApi, /allow_destructive_sql/);

assert.match(stream, /readAiSseStream/);
assert.match(stream, /Malformed AI stream event/);
assert.match(stream, /Unsupported AI stream event/);
assert.match(stream, /type: "chunk"/);
assert.match(stream, /type: "done"/);
assert.match(stream, /type: "error"/);
assert.match(stream, /AbortError/);

assert.match(index, /ai: AiApi;/);
assert.match(index, /ai: new AiApi\(client\)/);
assert.match(index, /export \{ ApiClient, AuthApi, AiApi, BillingApi, BackupsApi, ConnectionApi, ExtensionApi, MigrationsApi, MonitoringApi, NotificationsApi, TeamsApi, UsersApi \};/);
assert.match(client, /accessToken\(\): string \| null \| undefined/);
assert.match(errors, /isAiQuotaFailure/);
assert.match(errors, /isAiSchemaCacheFailure/);
assert.match(errors, /isAiUnavailableFailure/);
assert.equal(packageJson.scripts["test:ai-domain"], "node scripts/test-ai-domain-contract.mjs");
assert.ok(packageJson.scripts.test.includes("npm run test:ai-domain"));

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `Missing opening brace for: ${startPattern}`);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`Missing closing brace for: ${startPattern}`);
}
