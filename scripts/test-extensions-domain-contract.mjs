import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const extensionApi = readFileSync("src/lib/api/engine/extension.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Extensions API surface. This
// checks the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/extensions.md on purpose: the doc is a fragile,
// hand-maintained artifact and must not be the source of truth for whether
// the code itself is correct.

const routeMethods = ["list", "listInstalled", "get", "enable", "disable"];
const classifierMethods = ["classifyFailure"];
const validatorMethods = [
  "validateConnectionIdInput",
  "validateExtensionPathInput",
  "validateEnableInput",
  "validateDisableInput",
];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = extensionApi.match(new RegExp(`\\n {2}${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `ExtensionApi#${name} is defined exactly once`);
}

// 2. No public methods exist beyond the ones this contract knows about
// (routes + validators + classifier) -- catches a silent addition that never
// got a route-level test written for it.
const classBodyEnd = extensionApi.indexOf("\n}\n\nfunction compactEnableRequest");
assert.notEqual(classBodyEnd, -1, "sanity: found the class-closing marker delimiting the public method surface");
const classBody = extensionApi.slice(0, classBodyEnd);
const declaredPublicMethods = [
  ...classBody.matchAll(/\n {2}([a-zA-Z][a-zA-Z0-9]*)\([^)]*\)[^{;]*\{/g),
].map(([, name]) => name).filter((name) => name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
const knownPublicMethods = [...routeMethods, ...validatorMethods, ...classifierMethods];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...knownPublicMethods].sort(),
  "ExtensionApi's public method set must match the domain contract's known method list " +
    "(add a new route/validator/classifier contract test when adding a method here)"
);

// 3. Every network-calling route method routes through the shared client and
// explicitly declares expectedStatuses -- catches a method silently
// defaulting to [200] when the backend actually returns something else.
for (const name of routeMethods) {
  const body = matchMethodBlock(extensionApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /this\.client\.request</, `${name} routes through client.request()`);
  assert.match(body, /expectedStatuses:\s*\[[\d, ]+\]/, `${name} explicitly declares its expected success status(es)`);
  assert.match(body, /token: credential/, `${name} forwards the caller's credential`);
  assert.match(body, /auth: credential === undefined/, `${name} defers to the ambient token when none is passed explicitly`);
}

// 4. Every route targets the /extensions base path.
assert.match(extensionApi, /const EXTENSIONS_BASE = "\/extensions";/, "EXTENSIONS_BASE is declared as /extensions");
for (const name of routeMethods) {
  const body = matchMethodBlock(extensionApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /EXTENSIONS_BASE/, `${name} builds its path from EXTENSIONS_BASE`);
}

// 5. Every route validates its input before issuing a network call -- catches
// a route silently skipping validation and sending unvalidated data straight
// to the backend.
const routeValidators = {
  list: "validateConnectionIdInput",
  listInstalled: "validateConnectionIdInput",
  get: "validateExtensionPathInput",
  enable: "validateEnableInput",
  disable: "validateDisableInput",
};
for (const [name, validatorName] of Object.entries(routeValidators)) {
  const body = matchMethodBlock(extensionApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, new RegExp(validatorName), `${name} calls ${validatorName} before making a network call`);
  const validationIndex = body.search(new RegExp(validatorName));
  const requestIndex = body.search(/this\.client\.request</);
  assert.ok(validationIndex < requestIndex, `${name} validates strictly before issuing the network request`);
}

// 6. Every route that fails validation short-circuits with a resolved
// validationFailure() -- it must never let a validation error fall through to
// an actual fetch call.
for (const name of routeMethods) {
  const body = matchMethodBlock(extensionApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /return Promise\.resolve\(validationFailure</, `${name} short-circuits with a resolved validationFailure() on invalid input`);
}

// 7. validationFailure() itself must produce a well-formed ApiResult failure
// shape consistent with the rest of the client (status 422, VALIDATION_ERROR
// code, ApiFailure meta) -- not a hand-rolled shape that would confuse
// downstream classifyFailure() calls.
const validationFailureFn = matchMethodBlock(extensionApi, /function validationFailure<T>\(/);
assert.match(validationFailureFn, /ok:\s*false/, "validationFailure() returns ok: false");
assert.match(validationFailureFn, /status:\s*422/, "validationFailure() reports HTTP 422");
assert.match(validationFailureFn, /code:\s*"VALIDATION_ERROR"/, "validationFailure() reports code VALIDATION_ERROR");
assert.match(validationFailureFn, /meta:\s*\{\s*status:\s*422/, "validationFailure()'s meta.status matches its error.status");

// 8. ExtensionApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ ExtensionApi \} from "\.\/engine\/extension";/, "index.ts imports ExtensionApi");
assert.match(index, /extensions: ExtensionApi;/, "index.ts declares extensions: ExtensionApi on the engine surface");
assert.match(index, /extensions: new ExtensionApi\(client\)/, "index.ts instantiates ExtensionApi with the shared client");
assert.match(index, /\n\s+ExtensionApi,/, "index.ts re-exports ExtensionApi");

// 9. Every ExtensionX type referenced from extension.ts is actually declared
// in types.ts -- catches typos and dead imports drifting in either
// direction.
const importBlock = matchBlock(extensionApi, /^import type \{\n {2}ApiFailure,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Extension[A-Za-z]+),?$/gm)].map(
  ([, name]) => name
);
assert.ok(importedTypeNames.length >= 5, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by extension.ts is declared in types.ts`);
}

// 10. The request/response interfaces referenced by name in extension.ts stay
// consistent with what enable/disable actually build and send -- catches a
// field being renamed in types.ts without the client code following.
const enableRequestShape = matchBlock(types, /export interface ExtensionEnableRequest \{/);
for (const field of ["name", "schema_name", "extension_dependencies", "dry_run", "apply_mode", "base_schema_epoch", "confirmed", "confirm_token"]) {
  assert.match(enableRequestShape, new RegExp(`${field}[:?]`), `ExtensionEnableRequest declares ${field}`);
}
const uninstallRequestShape = matchBlock(types, /export interface ExtensionUninstallRequest \{/);
for (const field of ["cascade", "extension_dependencies", "dry_run", "apply_mode", "base_schema_epoch", "confirmed", "confirm_token"]) {
  assert.match(uninstallRequestShape, new RegExp(`${field}[:?]`), `ExtensionUninstallRequest declares ${field}`);
}

// 11. compactEnableRequest/compactUninstallRequest only ever reference fields
// that are actually declared on their respective request interfaces -- catches
// a field being compacted that doesn't exist on the type (a silent typo).
const compactEnable = matchMethodBlock(extensionApi, /function compactEnableRequest\(/);
const compactEnableFields = [...compactEnable.matchAll(/\n\s+([a-z_]+):\s*body\.\1,?/g)].map(([, name]) => name);
for (const field of compactEnableFields) {
  assert.match(enableRequestShape, new RegExp(`${field}[:?]`), `compactEnableRequest's "${field}" field exists on ExtensionEnableRequest`);
}
const compactUninstall = matchMethodBlock(extensionApi, /function compactUninstallRequest\(/);
const compactUninstallFields = [...compactUninstall.matchAll(/\n\s+([a-z_]+):\s*body\.\1,?/g)].map(([, name]) => name);
for (const field of compactUninstallFields) {
  assert.match(uninstallRequestShape, new RegExp(`${field}[:?]`), `compactUninstallRequest's "${field}" field exists on ExtensionUninstallRequest`);
}

// 12. ExtensionCategory/ExtensionApplyMode/ExtensionSchemaChangeStatus enums
// stay internally consistent between types.ts and the runtime allowlists
// extension.ts actually enforces (APPLY_MODES).
const applyModeUnion = matchDeclaration(types, /export type ExtensionApplyMode =/);
const applyModeLiterals = [...applyModeUnion.matchAll(/"([a-z_]+)"/g)].map(([, value]) => value);
const applyModesSetLiteral = extensionApi.match(/const APPLY_MODES = new Set\(\[([^\]]+)\]\);/)?.[1] ?? "";
const enforcedApplyModes = [...applyModesSetLiteral.matchAll(/"([a-z_]+)"/g)].map(([, value]) => value);
assert.deepEqual([...applyModeLiterals].sort(), [...enforcedApplyModes].sort(), "APPLY_MODES (runtime allowlist) matches ExtensionApplyMode (type) exactly");

// 13. ExtensionInstallResult (the shared enable/disable response shape)
// carries every field the client's compact/validate/classify logic assumes
// exists -- catches a field being silently dropped from the shape.
const installResultShape = matchBlock(types, /export interface ExtensionInstallResult \{/);
for (const field of ["sql", "dry_run", "status", "error", "code", "message", "affected_objects", "risk_level", "risk_reasons", "conflicts", "warnings", "requires_confirmation", "extensions_required", "migration_id", "migration_version", "migration_label"]) {
  assert.match(installResultShape, new RegExp(`${field}[:?]`), `ExtensionInstallResult declares ${field}`);
}

// 14. Package.json wires up a script for every route plus the domain and
// errors scripts, and the aggregate test:extensions script runs all of them.
const routeScriptSlugs = ["extensions-list", "extensions-list-installed", "extensions-get", "extensions-enable", "extensions-disable"];
for (const slug of routeScriptSlugs) {
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:extensions"].includes(`npm run test:${slug}`),
    `test:extensions runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:extensions-errors"], "package.json registers test:extensions-errors");
assert.ok(
  packageJson.scripts["test:extensions"].includes("npm run test:extensions-errors"),
  "test:extensions runs test:extensions-errors"
);
assert.ok(packageJson.scripts["test:extensions-domain"], "package.json registers test:extensions-domain");
assert.ok(
  packageJson.scripts["test:extensions"].includes("npm run test:extensions-domain"),
  "test:extensions runs test:extensions-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:extensions"), "top-level test script runs test:extensions");

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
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
