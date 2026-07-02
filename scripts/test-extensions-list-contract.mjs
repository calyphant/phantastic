import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const extensionApi = readFileSync("src/lib/api/engine/extension.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ExtensionApi#list: verifies the connection id is
// validated before any network call, the route/verb/status are correct, and
// the request is properly authenticated/credentialed -- independent of
// extensions.md.

const method = matchMethodBlock(extensionApi, /\n {2}list\(/);
assert.match(method, /validateConnectionIdInput\(connectionId\)/, "list validates connectionId before calling the network");
assert.match(method, /`\$\{EXTENSIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}`/, "list builds its URL from EXTENSIONS_BASE plus a percent-encoded id");
assert.match(method, /method:\s*"GET"/, "list issues GET");
assert.match(method, /expectedStatuses:\s*\[200\]/, "list expects 200");
assert.match(method, /token: credential/, "list forwards the caller's credential");
assert.match(method, /auth: credential === undefined/, "list defers to the ambient token when none is passed explicitly");
assert.match(method, /signal/, "list forwards the abort signal");

// A validation failure must short-circuit before this.client.request is called.
const validationIndex = method.search(/validateConnectionIdInput\(connectionId\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "list validates connectionId before issuing the request");
assert.match(method, /if \(!validation\.valid\)\s*\n?\s*return Promise\.resolve\(validationFailure</, "list short-circuits on invalid connectionId without calling the network");

// connectionId validation is a strict UUID match, not a loose truthy check.
assert.match(extensionApi, /const UUID_PATTERN = \/\^\[0-9a-f\]\{8\}-/, "UUID_PATTERN is a real UUID regex, not a loose check");
const idValidator = matchMethodBlock(extensionApi, /\n {2}validateConnectionIdInput\(/);
assert.match(idValidator, /UUID_PATTERN\.test\(connectionId\)/, "validateConnectionIdInput tests against UUID_PATTERN");

// Return type must be the full list shape (installed_count/total_available),
// not the filtered installed-only shape -- catches a copy/paste swap with
// listInstalled.
assert.match(extensionApi, /list\(\s*\n\s*connectionId: string,\s*\n\s*credential\?: string \| null,\s*\n\s*signal\?: AbortSignal\s*\n\s*\): Promise<ApiResult<ExtensionListResponse>>/, "list() is typed to return ExtensionListResponse, not InstalledExtensionListResponse");

assert.ok(packageJson.scripts["test:extensions-list"], "package.json registers test:extensions-list");
assert.ok(packageJson.scripts["test:extensions"], "package.json includes aggregate test:extensions script");
assert.ok(
  packageJson.scripts["test:extensions"].includes("npm run test:extensions-list"),
  "test:extensions runs test:extensions-list"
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
