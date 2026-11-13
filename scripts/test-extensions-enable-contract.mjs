import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const extensionApi = readFileSync("src/lib/api/engine/extension.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ExtensionApi#enable: verifies the request body is
// compacted and validated (name, schema_name, governance fields) before any
// network call, the route targets /enable, and both success statuses
// (200 dry-run, 201 applied) are accepted -- independent of extensions.md.

const method = matchMethodBlock(extensionApi, /\n {2}enable\(/);
assert.match(method, /compactEnableRequest\(body\)/, "enable compacts the request body before validating/sending it");
assert.match(method, /validateEnableInput\(requestBody, connectionId\)/, "enable validates the compacted body and connectionId before calling the network");
assert.match(method, /`\$\{EXTENSIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/enable`/, "enable builds its URL from EXTENSIONS_BASE plus the id plus /enable");
assert.match(method, /method:\s*"POST"/, "enable issues POST");
assert.match(method, /body:\s*requestBody/, "enable sends the compacted body, not the raw caller-supplied body");
assert.match(method, /expectedStatuses:\s*\[200,\s*201\]/, "enable accepts both 200 (dry-run) and 201 (applied)");
assert.match(method, /token: credential/, "enable forwards the caller's credential");
assert.match(method, /auth: credential === undefined/, "enable defers to the ambient token when none is passed explicitly");

const validationIndex = method.search(/validateEnableInput\(requestBody, connectionId\)/);
const requestIndex = method.search(/this\.client\.request</);
assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, "enable validates before issuing the request");

// compactEnableRequest must strip undefined fields but preserve every
// documented request field name -- catches a field being silently dropped or
// renamed on the way into the request body.
const compactor = matchMethodBlock(extensionApi, /function compactEnableRequest\(/);
assert.match(compactor, /compactUndefined\(/, "compactEnableRequest strips undefined fields via compactUndefined");
for (const field of ["name", "schema_name", "extension_dependencies", "dry_run", "apply_mode", "base_schema_epoch", "confirmed", "confirm_token"]) {
  assert.match(compactor, new RegExp(`\\b${field}:\\s*body\\.${field}\\b`), `compactEnableRequest forwards ${field}`);
}

// validateEnableInput must actually check the extension name pattern, the
// schema name pattern (when provided), and delegate governance-field checks
// -- not silently accept anything.
const enableValidator = matchMethodBlock(extensionApi, /\n {2}validateEnableInput\(/);
assert.match(enableValidator, /validateExtensionName\(body\.name\)/, "validateEnableInput validates body.name via validateExtensionName");
assert.match(enableValidator, /SCHEMA_NAME_PATTERN\.test\(body\.schema_name\)/, "validateEnableInput validates body.schema_name against SCHEMA_NAME_PATTERN when present");
assert.match(enableValidator, /validateGovernanceFields\(body\)/, "validateEnableInput delegates apply_mode/base_schema_epoch checks to validateGovernanceFields");

// schema_name is optional -- the pattern check must be gated on it actually
// being provided, not applied unconditionally (which would reject requests
// that omit it and rely on the backend's "public" default).
assert.match(enableValidator, /body\.schema_name !== undefined\s*&&\s*!SCHEMA_NAME_PATTERN\.test\(body\.schema_name\)/, "validateEnableInput only checks schema_name pattern when schema_name is provided");

// SCHEMA_NAME_PATTERN must actually be a valid-Postgres-identifier regex
// (letter/underscore start, alnum/underscore continuation) -- not a loose
// check that would let SQL-unsafe values reach the backend.
assert.match(extensionApi, /const SCHEMA_NAME_PATTERN = \/\^\[a-zA-Z_\]\[a-zA-Z0-9_\]\*\$\//, "SCHEMA_NAME_PATTERN enforces a valid Postgres identifier shape");

// validateGovernanceFields must reject an apply_mode outside the known enum
// and a negative/non-integer base_schema_epoch, while allowing null/undefined
// (both mean "use the backend default").
const governanceValidator = matchMethodBlock(extensionApi, /function validateGovernanceFields\(/);
assert.match(governanceValidator, /APPLY_MODES\.has\(body\.apply_mode\)/, "validateGovernanceFields checks apply_mode against the APPLY_MODES allowlist");
assert.match(governanceValidator, /Number\.isInteger\(body\.base_schema_epoch\)/, "validateGovernanceFields requires base_schema_epoch to be an integer");
assert.match(governanceValidator, /body\.base_schema_epoch < 0/, "validateGovernanceFields rejects a negative base_schema_epoch");
assert.match(extensionApi, /const APPLY_MODES = new Set\(\["now", "pending", "review_required", "background", "queued"\]\);/, "APPLY_MODES contains exactly the five documented governance apply modes");

assert.ok(packageJson.scripts["test:extensions-enable"], "package.json registers test:extensions-enable");
assert.ok(
  packageJson.scripts["test:extensions"].includes("npm run test:extensions-enable"),
  "test:extensions runs test:extensions-enable"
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
