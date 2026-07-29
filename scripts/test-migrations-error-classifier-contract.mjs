import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const docs = readFileSync("src/docs/api/migrations.md", "utf8");
const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const documentedCodes = new Set([
  ...[...docs.matchAll(/^\| `([A-Z0-9_]+)` \| \d+/gm)].map(([, code]) => code.toLowerCase()),
  "token_expired",
]);
const blueprintCodes = [
  ...readFileSync("plan/migrations/migrations-implementation-blueprint.md", "utf8").matchAll(
    /^\| `([A-Z0-9_]+)`\s+\| `([a-z0-9_]+)`/gm
  ),
].map(([, , type]) => type);
for (const code of blueprintCodes) documentedCodes.add(code);

assert.ok(documentedCodes.size >= 40, "sanity: parsed the documented migrations error-code matrix");

const failureTypeDecl = matchDeclaration(types, /export type MigrationFailureType =/);
const declaredFailureTypes = new Set(
  [...failureTypeDecl.matchAll(/"([a-z0-9_]+)"/g)].map(([, value]) => value)
);
const runtimeCodesBlock = matchDeclaration(
  migrationsApi,
  /const MIGRATION_ERROR_CODES = new Set<MigrationFailureType>\(\[/
);
const runtimeCodes = new Set(
  [...runtimeCodesBlock.matchAll(/"([a-z0-9_]+)"/g)].map(([, value]) => value)
);

for (const code of documentedCodes) {
  assert.ok(
    declaredFailureTypes.has(code),
    `MigrationFailureType declares documented code ${code}`
  );
  assert.ok(runtimeCodes.has(code), `MIGRATION_ERROR_CODES maps documented code ${code}`);
}

for (const runtimeCode of runtimeCodes) {
  assert.ok(
    declaredFailureTypes.has(runtimeCode),
    `runtime migration error code ${runtimeCode} is declared on MigrationFailureType`
  );
}

for (const fallback of ["validation", "not_found", "unknown"]) {
  assert.ok(
    declaredFailureTypes.has(fallback),
    `MigrationFailureType includes fallback ${fallback}`
  );
  assert.ok(
    !runtimeCodes.has(fallback),
    `${fallback} remains a classifier fallback, not a backend code`
  );
}

const classifier = matchMethodBlock(migrationsApi, /\n {2}classifyFailure\(/);
assert.match(
  classifier,
  /domainCode\(failure\)\?\.toLowerCase\(\)/,
  "classifyFailure normalizes backend codes to lowercase"
);
assert.match(
  classifier,
  /failure\.meta\.status === 422/,
  "classifyFailure maps 422 validation failures"
);
assert.match(
  classifier,
  /MIGRATION_ERROR_CODES\.has\(code as MigrationFailureType\)/,
  "classifyFailure checks the full migration code set"
);
assert.match(classifier, /failure\.meta\.status === 404/, "classifyFailure keeps a 404 fallback");
assert.match(classifier, /return "unknown";/, "classifyFailure keeps a final unknown fallback");

assert.ok(
  packageJson.scripts["test:migrations-errors"],
  "package.json registers test:migrations-errors"
);
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-errors"),
  "test:migrations runs test:migrations-errors"
);

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
}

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
