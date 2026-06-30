import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const doc = readFileSync("src/docs/api/extensions.md", "utf8");
const api = readFileSync("src/lib/api/engine/extension.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const errors = readFileSync("src/lib/api/errors.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

for (const route of [
  "## GET /{connection_id}",
  "## GET /{connection_id}/installed",
  "## GET /{connection_id}/{extension_name}",
  "## POST /{connection_id}/enable",
  "## DELETE /{connection_id}/{extension_name}",
]) {
  assert.ok(doc.includes(route), `doc includes ${route}`);
}

for (const code of ["HTTP_ERROR", "UNAUTHENTICATED", "VALIDATION_ERROR", "INTERNAL_ERROR"]) {
  assert.ok(doc.includes(`\`${code}\``), `doc includes ${code}`);
}
assert.match(doc, /\{error, code, detail, request_id\}/);
assert.match(errors, /code: typeof envelope\?\.code === "string" \? envelope\.code : undefined/);
assert.match(
  errors,
  /request_id: typeof envelope\?\.request_id === "string" \? envelope\.request_id : undefined/
);

for (const name of [
  "ExtensionCategory",
  "ExtensionApplyMode",
  "ExtensionSchemaChangeStatus",
  "ExtensionInfo",
  "ExtensionListResponse",
  "InstalledExtensionListResponse",
  "ExtensionEnableRequest",
  "ExtensionUninstallRequest",
  "ExtensionInstallResult",
  "ExtensionFailureType",
]) {
  assert.match(types, new RegExp(`export (type|interface) ${name}`), `types export ${name}`);
}

const category = matchDeclaration(types, /export type ExtensionCategory =/);
for (const value of [
  "ai",
  "data_types",
  "geospatial",
  "language",
  "monitoring",
  "performance",
  "search",
  "security",
  "time_series",
  "utility",
  "other",
]) {
  assert.match(category, new RegExp(`"${value}"`), `category includes ${value}`);
}

const status = matchDeclaration(types, /export type ExtensionSchemaChangeStatus =/);
for (const value of [
  "applied",
  "pending",
  "queued",
  "blocked",
  "needs-review",
  "failed",
  "applying",
  "refresh-needed",
]) {
  assert.match(status, new RegExp(`"${value}"`), `status includes ${value}`);
}

const detail = matchBlock(types, /export interface ExtensionInfo \{/);
for (const field of [
  "name: string;",
  "default_version: string | null;",
  "installed_version: string | null;",
  "installed: boolean;",
  "display_name: string;",
  "description: string;",
  "category: ExtensionCategory;",
  "requires_superuser: boolean;",
  "docs_url: string | null;",
  "is_curated: boolean;",
]) {
  assert.ok(detail.includes(field), `ExtensionInfo includes ${field}`);
}

const enableRequest = matchBlock(types, /export interface ExtensionEnableRequest \{/);
for (const field of [
  "name: string;",
  "schema_name?: string;",
  "extension_dependencies?: string[];",
  "dry_run?: boolean;",
  "apply_mode?: ExtensionApplyMode | null;",
  "base_schema_epoch?: number | null;",
  "confirmed?: boolean;",
  "confirm_token?: string | null;",
]) {
  assert.ok(enableRequest.includes(field), `enable request includes ${field}`);
}

const result = matchBlock(types, /export interface ExtensionInstallResult \{/);
for (const field of [
  "sql: string[];",
  "status: ExtensionSchemaChangeStatus | null;",
  "code: string | null;",
  "next_actions?: ExtensionNextAction[];",
  "parent_id?: string | null;",
  "series_id?: string | null;",
  "applied?: boolean;",
  "object_schema_epochs?: ExtensionObjectSchemaEpoch[];",
]) {
  assert.ok(result.includes(field), `install result includes ${field}`);
}

for (const method of ["list", "listInstalled", "get", "enable", "disable"]) {
  assert.match(api, new RegExp(`\\n  ${method}\\(`), `ExtensionApi implements ${method}`);
}
for (const path of [
  "`${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}`",
  "`${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}/installed`",
  "`${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}/${encodeURIComponent(extensionName)}`",
  "`${EXTENSIONS_BASE}/${encodeURIComponent(connectionId)}/enable`",
]) {
  assert.ok(api.includes(path), `api includes path ${path}`);
}
assert.match(api, /expectedStatuses: \[200, 201\]/);
assert.match(api, /expectedStatuses: \[200\]/);
assert.ok(api.includes("const EXTENSION_NAME_PATTERN = /^[\\w-]+$/;"));
assert.ok(api.includes("const SCHEMA_NAME_PATTERN = /^[a-zA-Z_][a-zA-Z0-9_]*$/;"));
assert.match(api, /classifyFailure\(failure: ApiFailure\): ExtensionFailureType/);
assert.match(api, /failure\.error\.code === "UNAUTHENTICATED"/);
assert.match(api, /failure\.error\.code === "VALIDATION_ERROR"/);
assert.match(api, /detail === "Workspace context is required\."/);
assert.match(api, /detail === "Connection not found\."/);
assert.match(api, /detail\?\.startsWith\("Database pool unreachable:"\)/);

assert.match(index, /engine: \{\n    migrations: MigrationsApi;\n    extensions: ExtensionApi;\n    connections: ConnectionApi;\n    backups: BackupsApi;\n  \}/);
assert.match(index, /extensions: new ExtensionApi\(client\)/);
assert.match(index, /export \{ ApiClient, AuthApi, AiApi, BillingApi, BackupsApi, ConnectionApi, ExtensionApi, MigrationsApi, MonitoringApi, NotificationsApi, TeamsApi, UsersApi \};/);
assert.equal(
  packageJson.scripts["test:extensions-contract"],
  "node scripts/test-extensions-contract.mjs"
);
assert.ok(packageJson.scripts["test:extensions"].includes("test:extensions-contract"));

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
}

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
