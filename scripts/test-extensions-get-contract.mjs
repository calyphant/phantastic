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
assertIncludes(docs, "## GET /{connection_id}/{extension_name}", "docs route heading");
assertIncludes(docs, "catalogue", "docs catalogue lookup");

// Docs: Response shape
assertIncludes(docs, '"name":', "docs name field");
assertIncludes(docs, '"installed_version":', "docs installed_version");
assertIncludes(docs, '"display_name":', "docs display_name");
assertIncludes(docs, '"is_curated":', "docs is_curated");

// Docs: Path params
assertIncludes(docs, "`connection_id`", "docs connection_id param");
assertIncludes(docs, "`extension_name`", "docs extension_name param");
assertIncludes(docs, "^[\\w\\-]+$", "docs name validation pattern");

// Types: ExtensionDetail (alias for ExtensionInfo)
assertIncludes(types, "export type ExtensionDetail = ExtensionInfo", "types ExtensionDetail alias");

// API: get method
assertIncludes(api, "get(", "api get method");
assertIncludes(api, "EXTENSIONS_BASE", "api get path");
assertIncludes(api, "method: \"GET\"", "api GET method");
assertIncludes(api, "expectedStatuses: [200]", "api expected 200");
assertIncludes(api, "validateExtensionPathInput", "api path validation");

// API: validateExtensionPathInput checks name pattern
assertIncludes(api, "EXTENSION_NAME_PATTERN", "api name pattern");
assertIncludes(api, "/^[\\w-]+$/", "api regex pattern");

console.log("Extensions get contract is aligned.");