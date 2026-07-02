import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const adminApi = readFileSync("src/lib/api/platform/admin.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Admin API surface. This does not
// reference src/docs/api/admin.md on purpose: the doc is a fragile, hand
// maintained artifact and must not be a source of truth for whether the
// implementation itself is internally consistent and wired up correctly.

const routeMethods = [
  "listUsers",
  "getUser",
  "updateUserTier",
  "toggleUserBan",
  "verifyUser",
  "deleteUser",
  "listUserApiKeys",
  "revokeUserApiKey",
  "impersonateUser",
  "exportUser",
  "listTempUsers",
  "createTempUser",
  "deleteTempUser",
  "getWorkspace",
  "deleteWorkspace",
  "transferWorkspace",
  "exportWorkspace",
  "getWorkspaceAiCredits",
  "grantWorkspaceAiCredits",
  "deductWorkspaceAiCredits",
  "getWorkspaceSubscription",
  "cancelWorkspaceSubscription",
  "getConnection",
  "deleteConnection",
  "unlockConnection",
  "getMigration",
  "rollbackMigration",
  "forceApplyMigration",
  "listInvoices",
  "getInvoice",
  "listPayments",
  "getPayment",
  "refundPayment",
  "listAuditLogs",
  "getStats",
  "runDiagnostics",
  "runDiagnosticCheck",
  "setFeatureFlag",
  "removeFeatureFlag",
  "getSystemFlag",
  "setSystemFlag",
  "listSystemFlags",
  "setUserRateLimit",
  "removeUserRateLimit",
  "bulkBanUsers",
  "bulkUpdateUserTier",
  "getSystemSetting",
  "setSystemSetting",
  "recalculateExtensions",
];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = adminApi.match(new RegExp(`\\n  ${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `AdminApi#${name} is defined exactly once`);
}

// 2. No route methods exist beyond the ones this contract knows about --
// catches silent additions that never got a route-level test written for them.
const declaredPublicMethods = [
  ...adminApi.matchAll(/\n  ([a-zA-Z][a-zA-Z0-9]*)\(/g),
].map(([, name]) => name).filter((name) => name !== "authed" && name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...routeMethods].sort(),
  "AdminApi's public method set must match the domain contract's known route list " +
    "(add a new route contract test when adding a method here)"
);

// 3. Every route method delegates through the shared `authed` helper -- this is
// what guarantees the /admin base path, bearer auth wiring, and consistent
// error handling apply uniformly across the whole domain.
for (const name of routeMethods) {
  const start = adminApi.search(new RegExp(`\\n  ${name}\\(`));
  const openParen = adminApi.indexOf("(", start);
  const closeParen = findMatchingParen(adminApi, openParen);
  const openBrace = adminApi.indexOf("{", closeParen);
  const body = readBalancedBlock(adminApi, start, openBrace);
  assert.match(body, /this\.authed(?:<[^>]*>)?\(/, `${name} routes through authed()`);
}

// 4. The shared authed() helper enforces the domain-wide invariants: fixed
// base path, default-200 success, bearer token pass-through.
const authed = matchMethodBlock(adminApi, /  private authed<T>\(/);
assert.match(authed, /const ADMIN_BASE = "\/admin";/.test(adminApi) ? /ADMIN_BASE/ : /never/);
assert.match(authed, /method: "GET" \| "POST" \| "PATCH" \| "DELETE"/);
assert.match(authed, /expectedStatuses: readonly number\[\] = \[200\]/);
assert.match(authed, /token,\s*\n\s*auth: token === undefined/);
assert.match(authed, /return this\.client\.request<T>\(`\$\{ADMIN_BASE\}\$\{path\}`/);

// 5. Every path-building call encodes its dynamic segments -- guards against a
// regression that would let a raw id/slug break out of the URL path.
const pathBuilders = [
  ...adminApi.matchAll(/`\/[a-zA-Z0-9/_-]*\$\{([a-zA-Z]+)\}[^`]*`/g),
];
for (const [template, firstVar] of pathBuilders) {
  if (template.includes("query(")) continue;
  assert.match(
    template,
    /encodeURIComponent\(/,
    `interpolated path template encodes its dynamic segment: ${template}`
  );
}

// 6. AdminApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ AdminApi \} from "\.\/platform\/admin";/);
assert.match(index, /admin: AdminApi;/);
assert.match(index, /admin: new AdminApi\(client\)/);
assert.match(index, /\n\s+AdminApi,/);

// 7. AdminTier is the single source of truth for tier values across the admin
// surface and must not silently diverge into stale values (e.g. tiers that no
// longer exist anywhere else in the type system).
const tierDeclaration = matchDeclaration(types, /export type AdminTier =/);
assert.match(tierDeclaration, /"explorer"/);
assert.match(tierDeclaration, /"team"/);
assert.match(tierDeclaration, /"business"/);
assert.match(tierDeclaration, /"enterprise"/);
assert.equal(
  (tierDeclaration.match(/"/g) ?? []).length,
  8,
  "AdminTier has exactly 4 tier values (no stray/legacy tiers)"
);

// 8. Every request/response type referenced from admin.ts is actually declared
// in types.ts -- catches typos and dead imports going stale in either direction.
const importBlock = matchBlock(adminApi, /^import type \{\n {2}Admin/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Admin[A-Za-z]+),?$/gm)].map(
  ([, name]) => name
);
assert.ok(importedTypeNames.length > 30, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(
    `export (?:interface|type) ${typeName}\\b`
  ).test(types);
  assert.ok(declared, `${typeName} imported by admin.ts is declared in types.ts`);
}

// 9. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:admin script runs all of them.
for (const name of routeMethods) {
  const slug = `admin-${kebab(name)}`;
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:admin"].includes(`npm run test:${slug}`),
    `test:admin runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:admin-domain"], "package.json registers test:admin-domain");
assert.ok(
  packageJson.scripts["test:admin"].includes("npm run test:admin-domain"),
  "test:admin runs test:admin-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:admin"), "top-level test script runs test:admin");

function kebab(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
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
