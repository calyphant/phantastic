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
assertIncludes(docs, "## DELETE /{connection_id}/{extension_name}", "docs route heading");
assertIncludes(docs, "Uninstall a PostgreSQL extension", "docs description");
assertIncludes(docs, "RESTRICT", "docs RESTRICT default");
assertIncludes(docs, "cascade", "docs cascade param");

// Docs: Request body
assertIncludes(docs, '"cascade":', "docs cascade field");
assertIncludes(docs, '"dry_run":', "docs dry_run field");
assertIncludes(docs, "`apply_mode`", "docs apply_mode field");
assertIncludes(docs, "confirmed", "docs confirmed");

// Docs: Path params
assertIncludes(docs, "`extension_name`", "docs extension_name param");
assertIncludes(docs, "^[\\w\\-]+$", "docs name validation pattern");

// Docs: Response shape
assertIncludes(docs, '"sql":', "docs sql field");
assertIncludes(docs, '"affected_objects":', "docs affected_objects");
assertIncludes(docs, '"risk_level":', "docs risk_level");
assertIncludes(docs, '"risk_reasons":', "docs risk_reasons");
assertIncludes(docs, '"operation": "uninstall"', "docs uninstall operation");
assertIncludes(docs, "CASCADE may remove dependent database objects", "docs cascade warning");

// Docs: Backend behavior
assertIncludes(docs, "DROP EXTENSION", "docs DROP EXTENSION");
assertIncludes(docs, "source_action", "docs source_action");
assertIncludes(docs, '"uninstall_extension"', "docs uninstall_action");

// Docs: Status codes
assertIncludes(docs, "`200`", "docs 200");
assertIncludes(docs, "`422`", "docs 422 validation");

// Types: ExtensionUninstallRequest
assertIncludes(types, "export interface ExtensionUninstallRequest", "types ExtensionUninstallRequest");
assertIncludes(types, "cascade?: boolean", "types cascade");
assertIncludes(types, "extension_dependencies?: string[]", "types extension_dependencies");
assertIncludes(types, "dry_run?: boolean", "types dry_run");
assertIncludes(types, "apply_mode?: ExtensionApplyMode | null", "types apply_mode");
assertIncludes(types, "base_schema_epoch?: number | null", "types base_schema_epoch");
assertIncludes(types, "confirmed?: boolean", "types confirmed");
assertIncludes(types, "confirm_token?: string | null", "types confirm_token");

// Types: ExtensionOperation
assertIncludes(types, 'export type ExtensionOperation = "install" | "uninstall"', "types ExtensionOperation");
assertIncludes(types, '"uninstall"', "types uninstall value");

// API: disable method
assertIncludes(api, "disable(", "api disable method");
assertIncludes(api, "EXTENSIONS_BASE", "api disable path");
assertIncludes(api, "method: \"DELETE\"", "api DELETE method");
assertIncludes(api, "expectedStatuses: [200]", "api expected status");
assertIncludes(api, "ExtensionUninstallRequest", "api request type");
assertIncludes(api, "ExtensionInstallResult", "api response type");

// API: validation
assertIncludes(api, "validateDisableInput", "api disable validation");
assertIncludes(api, "EXTENSION_NAME_PATTERN", "api name pattern");

// API: classifyFailure maps UNAUTHENTICATED
assertIncludes(api, 'failure.error.code === "UNAUTHENTICATED"', "api unauthenticated handling");
assertIncludes(api, 'failure.error.code === "VALIDATION_ERROR"', "api validation handling");
assertIncludes(api, 'detail === "Workspace context is required."', "api workspace error");
assertIncludes(api, 'detail === "Connection not found."', "api not found error");
assertIncludes(api, 'detail?.startsWith("Database pool unreachable:")', "api pool error");

// API: ExtensionFailureType mapping
assertIncludes(api, 'return "unauthenticated"', "api unauthenticated");
assertIncludes(api, 'return "validation"', "api validation");
assertIncludes(api, 'return "workspace_required"', "api workspace_required");
assertIncludes(api, 'return "connection_not_found"', "api connection_not_found");
assertIncludes(api, 'return "database_pool_unreachable"', "api pool_unreachable");
assertIncludes(api, 'return "internal_error"', "api internal_error");
assertIncludes(api, 'return "unknown"', "api unknown");

console.log("Extensions disable contract is aligned.");