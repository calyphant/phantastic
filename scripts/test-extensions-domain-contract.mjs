import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/extensions.md");
const api = read("src/lib/api/engine/extension.ts");
const types = read("src/lib/api/types.ts");
const errors = read("src/lib/api/errors.ts");
const index = read("src/lib/api/index.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include ${needle}`);
}

// ─── Domain-wide ───────────────────────────────────────────────────────────────

// Error envelope
assertIncludes(docs, "error", "error envelope field");
assertIncludes(docs, "code", "code field");
assertIncludes(docs, "detail", "detail field");
assertIncludes(docs, "request_id", "request_id field");
assertIncludes(errors, 'code: typeof envelope?.code === "string" ? envelope.code : undefined', "error mapping code");
assertIncludes(errors, 'request_id: typeof envelope?.request_id === "string" ? envelope.request_id : undefined', "error mapping request_id");

// Error codes
assertIncludes(docs, "`HTTP_ERROR`", "HTTP_ERROR code");
assertIncludes(docs, "`UNAUTHENTICATED`", "UNAUTHENTICATED code");
assertIncludes(docs, "`VALIDATION_ERROR`", "VALIDATION_ERROR code");
assertIncludes(docs, "`INTERNAL_ERROR`", "INTERNAL_ERROR code");

// Types exported
for (const type of [
  "ExtensionInfo",
  "ExtensionListResponse",
  "InstalledExtensionListResponse",
  "ExtensionEnableRequest",
  "ExtensionUninstallRequest",
  "ExtensionAffectedObject",
  "ExtensionNextAction",
  "ExtensionObjectSchemaEpoch",
  "ExtensionInstallResult",
]) {
  assertIncludes(types, `export interface ${type}`, `types ${type}`);
}

// Types: ExtensionDetail (type alias) and ExtensionCategory (type alias)
assertIncludes(types, "export type ExtensionDetail = ExtensionInfo", "types ExtensionDetail");
assertIncludes(types, "export type ExtensionCategory", "types ExtensionCategory");
assertIncludes(types, "export type ExtensionApplyMode", "types ExtensionApplyMode");
assertIncludes(types, "export type ExtensionSchemaChangeStatus", "types ExtensionSchemaChangeStatus");
assertIncludes(types, "export type ExtensionRiskLevel = \"security_sensitive\"", "types ExtensionRiskLevel");
assertIncludes(types, 'export type ExtensionOperation = "install" | "uninstall"', "types ExtensionOperation");
assertIncludes(types, "export type ExtensionFailureType", "types ExtensionFailureType");

// API class
assertIncludes(api, "export class ExtensionApi", "ExtensionApi class");
assertIncludes(index, "extensions: new ExtensionApi(client)", "index registers ExtensionApi");

// Routes documented
for (const route of [
  "## GET /{connection_id}",
  "## GET /{connection_id}/installed",
  "## GET /{connection_id}/{extension_name}",
  "## POST /{connection_id}/enable",
  "## DELETE /{connection_id}/{extension_name}",
]) {
  assertIncludes(docs, route, "docs route");
}

// ─── ExtensionCategory enum ────────────────────────────────────────────────────
const categoryType = types.match(/export type ExtensionCategory =[\s\S]*?;/)?.[0] || "";
for (const cat of ["ai", "data_types", "geospatial", "language", "monitoring", "performance", "search", "security", "time_series", "utility", "other"]) {
  assertIncludes(categoryType, `"${cat}"`, `category ${cat}`);
}

// ─── ExtensionSchemaChangeStatus enum ─────────────────────────────────────────
const statusType = types.match(/export type ExtensionSchemaChangeStatus =[\s\S]*?;/)?.[0] || "";
for (const status of ["applied", "pending", "queued", "blocked", "needs-review", "failed", "applying", "refresh-needed"]) {
  assertIncludes(statusType, `"${status}"`, `status ${status}`);
}

// ─── ExtensionApplyMode enum ──────────────────────────────────────────────────
const applyModeType = types.match(/export type ExtensionApplyMode =[\s\S]*?;/)?.[0] || "";
for (const mode of ["now", "pending", "review_required", "background", "queued"]) {
  assertIncludes(applyModeType, `"${mode}"`, `apply_mode ${mode}`);
}

// ─── ExtensionFailureType union ──────────────────────────────────────────────
const failureType = types.match(/export type ExtensionFailureType =[\s\S]*?;/)?.[0] || "";
for (const failure of ["unauthenticated", "validation", "workspace_required", "connection_not_found", "database_pool_unreachable", "internal_error", "unknown"]) {
  assertIncludes(failureType, `"${failure}"`, `failure type ${failure}`);
}

console.log("Extensions domain contract is aligned.");