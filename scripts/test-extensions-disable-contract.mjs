import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const extensionApi = readFileSync("src/lib/api/engine/extension.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ExtensionApi#disable: verifies the request body
// (object or boolean-cascade shorthand) is normalized/compacted and validated
// before any network call, the route targets DELETE
// /{connectionId}/{extensionName}, and only 200 is accepted -- independent of
// extensions.md.

const method = matchMethodBlock(extensionApi, /\n {2}disable\(/);

// The boolean shorthand (`disable(id, name, true)`) must be normalized to
// `{ cascade: true }` before compaction -- not passed straight through, which
// would crash compactUninstallRequest's field access.
assert.match(method, /typeof body === "boolean" \? \{ cascade: body \} : body/, "disable normalizes a boolean shorthand argument into { cascade: body }");
assert.match(method, /compactUninstallRequest\(/, "disable compacts the (possibly normalized) request body before validating/sending it");
assert.match(method, /validateDisableInput\(connectionId, extensionName, requestBody\)/, "disable validates connectionId, extensionName, and the compacted body before calling the network");
assert.match(method, /`\$\{EXTENSIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/\$\{encodeURIComponent\(extensionName\)\}`/, "disable builds its URL from EXTENSIONS_BASE plus the percent-encoded id and extension name (no /enable or /disable suffix)");
assert.match(method, /method:\s*"DELETE"/, "disable issues DELETE");
assert.match(method, /body:\s*requestBody/, "disable sends the compacted body, not the raw caller-supplied body");
assert.match(method, /expectedStatuses:\s*\[200\]/, "disable expects exactly 200 (no 201 -- unlike enable, uninstall never returns 201)");
assert.match(method, /token: credential/, "disable forwards the caller's credential");
assert.match(method, /auth: credential === undefined/, "disable defers to the ambient token when none is passed explicitly");

const validationIndex = method.search(/validateDisableInput\(connectionId, extensionName, requestBody\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "disable validates before issuing the request");

// The default body parameter must default to {} (cascade defaults to false
// downstream), not to `true`/omitted-as-cascade -- catches an accidental
// destructive default.
assert.match(method.slice(0, method.indexOf(")")), /body: ExtensionUninstallRequest \| boolean = \{\}/, "disable's body parameter defaults to {} (non-destructive), not to cascade: true");

// compactUninstallRequest must strip undefined fields but preserve every
// documented request field name -- catches a field being silently dropped or
// renamed on the way into the request body.
const compactor = matchMethodBlock(extensionApi, /function compactUninstallRequest\(/);
assert.match(compactor, /compactUndefined\(/, "compactUninstallRequest strips undefined fields via compactUndefined");
for (const field of ["cascade", "extension_dependencies", "dry_run", "apply_mode", "base_schema_epoch", "confirmed", "confirm_token"]) {
  assert.match(compactor, new RegExp(`\\b${field}:\\s*body\\.${field}\\b`), `compactUninstallRequest forwards ${field}`);
}

// validateDisableInput must validate both path params (via
// validateExtensionPathInput) and delegate governance-field checks -- not
// silently accept anything.
const disableValidator = matchMethodBlock(extensionApi, /\n {2}validateDisableInput\(/);
assert.match(disableValidator, /validateExtensionPathInput\(connectionId, extensionName\)/, "validateDisableInput validates both path params via validateExtensionPathInput");
assert.match(disableValidator, /validateGovernanceFields\(body\)/, "validateDisableInput delegates apply_mode/base_schema_epoch checks to validateGovernanceFields");
assert.match(disableValidator, /if \(!pathValidation\.valid\) return pathValidation;/, "validateDisableInput short-circuits on invalid path params without evaluating governance fields");

assert.ok(packageJson.scripts["test:extensions-disable"], "package.json registers test:extensions-disable");
assert.ok(
  packageJson.scripts["test:extensions"].includes("npm run test:extensions-disable"),
  "test:extensions runs test:extensions-disable"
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
