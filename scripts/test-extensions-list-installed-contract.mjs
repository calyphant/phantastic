import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const extensionApi = readFileSync("src/lib/api/engine/extension.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ExtensionApi#listInstalled: verifies the
// connection id is validated before any network call, the route targets the
// /installed sub-path, and the response type is the filtered shape -- not a
// copy/paste of list() -- independent of extensions.md.

const method = matchMethodBlock(extensionApi, /\n {2}listInstalled\(/);
assert.match(method, /validateConnectionIdInput\(connectionId\)/, "listInstalled validates connectionId before calling the network");
assert.match(method, /`\$\{EXTENSIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/installed`/, "listInstalled builds its URL from EXTENSIONS_BASE plus the id plus /installed");
assert.match(method, /method:\s*"GET"/, "listInstalled issues GET");
assert.match(method, /expectedStatuses:\s*\[200\]/, "listInstalled expects 200");
assert.match(method, /token: credential/, "listInstalled forwards the caller's credential");
assert.match(method, /auth: credential === undefined/, "listInstalled defers to the ambient token when none is passed explicitly");
assert.match(method, /signal/, "listInstalled forwards the abort signal");

const validationIndex = method.search(/validateConnectionIdInput\(connectionId\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "listInstalled validates connectionId before issuing the request");

// Return type must be the filtered shape (count), not the full list shape
// (installed_count/total_available) -- catches a copy/paste swap with list().
assert.match(extensionApi, /listInstalled\(\s*\n\s*connectionId: string,\s*\n\s*credential\?: string \| null,\s*\n\s*signal\?: AbortSignal\s*\n\s*\): Promise<ApiResult<InstalledExtensionListResponse>>/, "listInstalled() is typed to return InstalledExtensionListResponse, not ExtensionListResponse");

// The two GET-list routes must hit distinct paths -- catches listInstalled
// silently falling back to the unfiltered list route.
const listMethod = matchMethodBlock(extensionApi, /\n {2}list\(/);
const listPath = listMethod.match(/`([^`]*EXTENSIONS_BASE[^`]*)`/)?.[1];
const listInstalledPath = method.match(/`([^`]*EXTENSIONS_BASE[^`]*)`/)?.[1];
assert.notEqual(listInstalledPath, listPath, "listInstalled's URL template differs from list()'s URL template");

assert.ok(packageJson.scripts["test:extensions-list-installed"], "package.json registers test:extensions-list-installed");
assert.ok(
  packageJson.scripts["test:extensions"].includes("npm run test:extensions-list-installed"),
  "test:extensions runs test:extensions-list-installed"
);

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function findMatchingParen(source, openParenIndex) {
  let depth = 0;
  for (let index = openParenIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(" || char === "{" || char === "[") depth += 1;
    if (char === ")" || char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  assert.fail("Unbalanced parens");
}

function readBalancedBlock(source, start, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Missing closing brace");
}
