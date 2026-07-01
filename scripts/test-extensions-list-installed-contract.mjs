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
assertIncludes(docs, "## GET /{connection_id}/installed", "docs route heading");
assertIncludes(docs, "installed only", "docs filter description");
assertIncludes(docs, "count", "docs count field");

// Docs: Response fields
assertIncludes(docs, '"extensions"', "docs extensions field");
assertIncludes(docs, '"count"', "docs count field");

// Types: InstalledExtensionListResponse
assertIncludes(types, "export interface InstalledExtensionListResponse", "types InstalledExtensionListResponse");
assertIncludes(types, "extensions: ExtensionInfo[]", "types extensions array");
assertIncludes(types, "count: number", "types count");

// API: listInstalled method
assertIncludes(api, "listInstalled(", "api listInstalled method");
assertIncludes(api, "EXTENSIONS_BASE", "api installed path");
assertIncludes(api, "method: \"GET\"", "api GET method");
assertIncludes(api, "expectedStatuses: [200]", "api expected 200");

console.log("Extensions listInstalled contract is aligned.");