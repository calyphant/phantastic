import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const extensionApi = readFileSync("src/lib/api/engine/extension.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ExtensionApi#get: verifies both path params
// (connectionId, extensionName) are validated before any network call, the
// route/verb/status are correct -- independent of extensions.md.

const method = matchMethodBlock(extensionApi, /\n {2}get\(/);
assert.match(method, /validateExtensionPathInput\(connectionId, extensionName\)/, "get validates both path params via validateExtensionPathInput before calling the network");
assert.match(method, /`\$\{EXTENSIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/\$\{encodeURIComponent\(extensionName\)\}`/, "get builds its URL from EXTENSIONS_BASE plus the percent-encoded id and extension name");
assert.match(method, /method:\s*"GET"/, "get issues GET");
assert.match(method, /expectedStatuses:\s*\[200\]/, "get expects 200");
assert.match(method, /token: credential/, "get forwards the caller's credential");
assert.match(method, /auth: credential === undefined/, "get defers to the ambient token when none is passed explicitly");

const validationIndex = method.search(/validateExtensionPathInput\(connectionId, extensionName\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "get validates path params before issuing the request");

// validateExtensionPathInput must actually chain both checks -- connectionId
// UUID shape AND extension name pattern -- rather than validating only one.
const pathValidator = matchMethodBlock(extensionApi, /\n {2}validateExtensionPathInput\(/);
assert.match(pathValidator, /validateConnectionIdInput\(connectionId\)/, "validateExtensionPathInput checks connectionId");
assert.match(pathValidator, /validateExtensionName\(extensionName\)/, "validateExtensionPathInput checks extensionName");
assert.match(pathValidator, /if \(!connectionValidation\.valid\) return connectionValidation;/, "validateExtensionPathInput short-circuits on an invalid connectionId without evaluating the extension name");

// The extension name pattern must be an actual whitelist regex, not a loose
// truthy/non-empty check, since it's echoed directly into the URL path.
assert.match(extensionApi, /const EXTENSION_NAME_PATTERN = \/\^\[\\w-\]\+\$\//, "EXTENSION_NAME_PATTERN is a strict allowlist regex");
const nameValidator = matchMethodBlock(extensionApi, /function validateExtensionName\(/);
assert.match(nameValidator, /EXTENSION_NAME_PATTERN\.test\(extensionName\)/, "validateExtensionName tests against EXTENSION_NAME_PATTERN");

assert.ok(packageJson.scripts["test:extensions-get"], "package.json registers test:extensions-get");
assert.ok(
  packageJson.scripts["test:extensions"].includes("npm run test:extensions-get"),
  "test:extensions runs test:extensions-get"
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
