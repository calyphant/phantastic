import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const extensionApi = readFileSync("src/lib/api/engine/extension.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ExtensionApi#classifyFailure: verifies every
// branch is reachable, mutually exclusive in priority order, and returns a
// value actually declared on ExtensionFailureType -- independent of
// extensions.md.

const classifier = matchMethodBlock(extensionApi, /\n {2}classifyFailure\(/);
assert.match(classifier, /classifyFailure\(failure: ApiFailure\): ExtensionFailureType/, "classifyFailure is typed to return ExtensionFailureType");

// Code-based checks (UNAUTHENTICATED/VALIDATION_ERROR/INTERNAL_ERROR) must
// come before any status/detail-text based checks, since the envelope's
// `code` is the authoritative signal when present.
const codeChecks = ["UNAUTHENTICATED", "VALIDATION_ERROR", "INTERNAL_ERROR"];
let lastCodeCheckIndex = -1;
for (const code of codeChecks) {
  const pattern = new RegExp(`failure\\.error\\.code === "${code}"`);
  assert.match(classifier, pattern, `classifyFailure checks failure.error.code === "${code}"`);
  const index = classifier.search(pattern);
  assert.ok(index > lastCodeCheckIndex, `classifyFailure checks ${code} in declared order, before status/detail-text checks`);
  lastCodeCheckIndex = index;
}
const detailDeclIndex = classifier.search(/const detail = detailText\(failure\.error\.detail\);/);
assert.ok(detailDeclIndex > lastCodeCheckIndex, "classifyFailure resolves detail text only after all code-based checks");

// workspace_required must precede the generic 404 connection_not_found
// fallback so a 403 is never misclassified.
const workspaceIndex = classifier.search(/return "workspace_required";/);
const connectionNotFoundIndex = classifier.search(/return "connection_not_found";/);
assert.ok(workspaceIndex !== -1 && connectionNotFoundIndex !== -1 && workspaceIndex < connectionNotFoundIndex, "classifyFailure checks workspace_required before connection_not_found");
assert.match(classifier, /failure\.error\.status === 403 \|\| detail === "Workspace context is required\."/, "classifyFailure classifies workspace_required by status 403 or the exact backend message");

// A named-extension-not-found 404 (distinct message) must be classified
// before the generic 404-implies-connection_not_found fallback, otherwise
// every extension-not-found response is silently mislabeled as
// connection_not_found.
const extensionNotFoundIndex = classifier.search(/return "extension_not_found";/);
assert.ok(extensionNotFoundIndex !== -1, "classifyFailure has an extension_not_found branch");
assert.ok(extensionNotFoundIndex < connectionNotFoundIndex, "classifyFailure checks extension_not_found before the generic 404 connection_not_found fallback");
assert.doesNotMatch(
  classifier.slice(0, extensionNotFoundIndex),
  /failure\.error\.status === 404/,
  "the generic `status === 404` check does not appear before the extension_not_found branch (it would shadow it)"
);

// database_pool_unreachable must be reachable by status or message prefix.
assert.match(classifier, /failure\.error\.status === 503 \|\| detail\?\.startsWith\("Database pool unreachable:"\)/, "classifyFailure classifies database_pool_unreachable by status 503 or the backend message prefix");

// Fallback must be "unknown", not silently return undefined.
assert.match(classifier, /return "unknown";\s*\n\s*\}$/, "classifyFailure ends with an explicit unknown fallback");

// Every string literal classifyFailure can return must be declared on
// ExtensionFailureType -- catches a classifier branch returning a value the
// type doesn't know about (or vice versa: a type value classifyFailure can
// never actually produce).
const returnedLiterals = [...classifier.matchAll(/return "([a-z_]+)";/g)].map(([, value]) => value);
assert.ok(returnedLiterals.length >= 6, "sanity: parsed a substantial number of return literals from classifyFailure");
const typeDecl = matchDeclaration(types, /export type ExtensionFailureType =/);
const declaredLiterals = [...typeDecl.matchAll(/"([a-z_]+)"/g)].map(([, value]) => value);
for (const literal of returnedLiterals) {
  assert.ok(declaredLiterals.includes(literal), `classifyFailure's "${literal}" return value is declared on ExtensionFailureType`);
}
for (const literal of declaredLiterals) {
  assert.ok(returnedLiterals.includes(literal), `ExtensionFailureType's "${literal}" is actually reachable from classifyFailure (not dead)`);
}

assert.ok(packageJson.scripts["test:extensions-errors"], "package.json registers test:extensions-errors");
assert.ok(
  packageJson.scripts["test:extensions"].includes("npm run test:extensions-errors"),
  "test:extensions runs test:extensions-errors"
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

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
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
