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
assertIncludes(docs, "## GET /{connection_id}", "docs route heading");
assertIncludes(docs, "pg_available_extensions", "docs pg query");
assertIncludes(docs, "platform catalogue", "docs catalogue");
assertIncludes(docs, "installed_count", "docs installed_count");
assertIncludes(docs, "total_available", "docs total_available");

// Docs: Response fields
assertIncludes(docs, '"extensions"', "docs extensions field");
assertIncludes(docs, '"installed_count"', "docs installed_count field");
assertIncludes(docs, '"total_available"', "docs total_available field");
assertIncludes(docs, '"name"', "docs name field");
assertIncludes(docs, '"installed_version"', "docs installed_version field");
assertIncludes(docs, '"display_name"', "docs display_name field");
assertIncludes(docs, '"is_curated"', "docs is_curated field");

// Docs: Status codes
assertIncludes(docs, "`200`", "docs 200");
assertIncludes(docs, "`401`", "docs 401");
assertIncludes(docs, "`403`", "docs 403");
assertIncludes(docs, "`404`", "docs 404");
assertIncludes(docs, "`503`", "docs 503");

// Types: ExtensionListResponse
assertIncludes(types, "export interface ExtensionListResponse", "types ExtensionListResponse");
assertIncludes(types, "extensions: ExtensionInfo[]", "types extensions array");
assertIncludes(types, "installed_count: number", "types installed_count");
assertIncludes(types, "total_available: number", "types total_available");

// Types: ExtensionInfo
assertIncludes(types, "export interface ExtensionInfo", "types ExtensionInfo");
assertIncludes(types, "name: string", "types name");
assertIncludes(types, "default_version: string | null", "types default_version");
assertIncludes(types, "installed_version: string | null", "types installed_version");
assertIncludes(types, "installed: boolean", "types installed");
assertIncludes(types, "display_name: string", "types display_name");
assertIncludes(types, "description: string", "types description");
assertIncludes(types, "category: ExtensionCategory", "types category");
assertIncludes(types, "requires_superuser: boolean", "types requires_superuser");
assertIncludes(types, "docs_url: string | null", "types docs_url");
assertIncludes(types, "is_curated: boolean", "types is_curated");

// API: list method
assertIncludes(api, "list(", "api list method");
assertIncludes(api, "EXTENSIONS_BASE", "api base path");
assertIncludes(api, "method: \"GET\"", "api GET method");
assertIncludes(api, "expectedStatuses: [200]", "api expected 200");

console.log("Extensions list contract is aligned.");