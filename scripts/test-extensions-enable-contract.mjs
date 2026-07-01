import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/extensions.md");
const api = read("src/lib/api/engine/extension.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include ${needle}`);
}

// Docs: Route exists
assertIncludes(docs, "## POST /{connection_id}/enable", "docs route heading");
assertIncludes(docs, "Install a PostgreSQL extension", "docs description");
assertIncludes(docs, "dry_run", "docs dry_run param");

// Docs: Request body
assertIncludes(docs, '"name":', "docs name field");
assertIncludes(docs, '"schema_name":', "docs schema_name field");
assertIncludes(docs, '"dry_run":', "docs dry_run field");
assertIncludes(docs, "`apply_mode`", "docs apply_mode field");
assertIncludes(docs, "Stale-state detection epoch", "docs base_schema_epoch");
assertIncludes(docs, "confirmed", "docs confirmed");

// Docs: Response shape
assertIncludes(docs, '"sql":', "docs sql field");
assertIncludes(docs, '"dry_run":', "docs response dry_run");
assertIncludes(docs, '"status":', "docs status field");
assertIncludes(docs, '"affected_objects":', "docs affected_objects");
assertIncludes(docs, '"risk_level":', "docs risk_level");
assertIncludes(docs, '"risk_reasons":', "docs risk_reasons");
assertIncludes(docs, '"requires_confirmation":', "docs requires_confirmation");
assertIncludes(docs, '"migration_id":', "docs migration_id");

// Docs: Status codes
assertIncludes(docs, "`201`", "docs 201");
assertIncludes(docs, "`200`", "docs 200 dry-run");
assertIncludes(docs, "`422`", "docs 422");

// Docs: Backend behavior
assertIncludes(docs, "CREATE EXTENSION", "docs CREATE EXTENSION");
assertIncludes(docs, "source_domain", "docs source_domain");
assertIncludes(docs, "source_action", "docs source_action");

// Types: ExtensionEnableRequest
assertIncludes(types, "export interface ExtensionEnableRequest", "types ExtensionEnableRequest");
assertIncludes(types, "name: string", "types name");
assertIncludes(types, "schema_name?: string", "types schema_name");
assertIncludes(types, "extension_dependencies?: string[]", "types extension_dependencies");
assertIncludes(types, "dry_run?: boolean", "types dry_run");
assertIncludes(types, "apply_mode?: ExtensionApplyMode | null", "types apply_mode");
assertIncludes(types, "base_schema_epoch?: number | null", "types base_schema_epoch");
assertIncludes(types, "confirmed?: boolean", "types confirmed");
assertIncludes(types, "confirm_token?: string | null", "types confirm_token");

// Types: ExtensionInstallResult
assertIncludes(types, "export interface ExtensionInstallResult", "types ExtensionInstallResult");
assertIncludes(types, "sql: string[]", "types sql array");
assertIncludes(types, "status: ExtensionSchemaChangeStatus | null", "types status");
assertIncludes(types, "error: string | null", "types error");
assertIncludes(types, "message: string | null", "types message");
assertIncludes(types, "affected_objects: ExtensionAffectedObject[]", "types affected_objects");
assertIncludes(types, "risk_level: ExtensionRiskLevel", "types risk_level");
assertIncludes(types, "risk_reasons: string[]", "types risk_reasons");
assertIncludes(types, "conflicts: unknown[]", "types conflicts");
assertIncludes(types, "warnings: unknown[]", "types warnings");
assertIncludes(types, "requires_confirmation: boolean", "types requires_confirmation");
assertIncludes(types, "extensions_required: string[]", "types extensions_required");
assertIncludes(types, "migration_id: string | null", "types migration_id");
assertIncludes(types, "migration_version: string | null", "types migration_version");
assertIncludes(types, "migration_label: string | null", "types migration_label");

// Types: ExtensionAffectedObject
assertIncludes(types, "export interface ExtensionAffectedObject", "types ExtensionAffectedObject");
assertIncludes(types, "type: string", "types object type");
assertIncludes(types, "name: string", "types object name");
assertIncludes(types, "operation: ExtensionOperation", "types operation");
assertIncludes(types, '"install"', "types install operation");

// Types: ExtensionRiskLevel
assertIncludes(types, 'export type ExtensionRiskLevel = "security_sensitive"', "types risk level");

// Types: ExtensionNextAction
assertIncludes(types, "export interface ExtensionNextAction", "types ExtensionNextAction");

// Types: ExtensionObjectSchemaEpoch
assertIncludes(types, "export interface ExtensionObjectSchemaEpoch", "types ExtensionObjectSchemaEpoch");

// API: enable method
assertIncludes(api, "enable(", "api enable method");
assertIncludes(api, "EXTENSIONS_BASE", "api enable path");
assertIncludes(api, "method: \"POST\"", "api POST method");
assertIncludes(api, "expectedStatuses: [200, 201]", "api expected statuses");
assertIncludes(api, "ExtensionEnableRequest", "api request type");
assertIncludes(api, "ExtensionInstallResult", "api response type");

// API: validation
assertIncludes(api, "validateEnableInput", "api enable validation");
assertIncludes(api, "validateExtensionName", "api name validator");
assertIncludes(api, "SCHEMA_NAME_PATTERN", "api schema pattern");
assertIncludes(api, "validateGovernanceFields", "api governance validation");

console.log("Extensions enable contract is aligned.");