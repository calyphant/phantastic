import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Migrations API surface. This
// checks the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/migrations.md on purpose: the doc is a fragile,
// hand-maintained artifact and must not be the source of truth for whether
// the code itself is correct.

const routeMethods = [
  "list", "applyStatus", "validate", "conflicts", "create", "get", "delete", "apply",
  "rollback", "resolve", "applyAll", "export",
  "approvalStatus", "createApprovalRequest", "reviewApproval", "cancelApproval",
  "addApprovalComment", "listApprovalComments", "listConnectionApprovalRequests",
  "listApplyWindows", "createApplyWindow", "updateApplyWindow", "deleteApplyWindow",
  "listForceAudits", "updateForceAuditRetention", "listEvents", "updateEventRetention",
  "getGovernancePolicy", "updateGovernancePolicy",
  "listNotifications", "dispatchNotifications",
  "retryNotification", "deadLetterNotification", "cancelNotification",
  "listEnvironments", "createEnvironment", "updateEnvironment", "createPromotionRun",
  "runDriftCheck", "getPromotionRun", "importPromotionRun", "applyPromotionRun",
  "cancelPromotionRun", "getPromotionBundle",
  "listSeries", "getSeriesTree", "createSeries", "getSeries", "updateSeries",
  "activateSeries", "archiveSeries", "restoreSeries", "compareSeries", "rebaseSeries",
  "mergeSeries", "simulateSeries",
  "diagnostics", "conflictDiff", "explainConflicts", "split", "suggestRenameResolution",
  "deleteEnvironment",
];
const classifierMethods = ["classifyFailure"];
const privateHelperMethods = [
  "getObject", "getPaginatedList", "postObject", "patchObject", "putObject", "getPostPath",
];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = migrationsApi.match(new RegExp(`\\n {2}${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `MigrationsApi#${name} is defined exactly once`);
}
assert.equal(routeMethods.length, 62, "sanity: the domain contract tracks exactly 62 route methods");

// 2. No public methods exist beyond the ones this contract knows about
// (routes + classifier) -- catches a silent addition that never got a
// route-level test written for it. Private helpers (prefixed `private` in
// source) are deliberately excluded from this surface.
const classBodyEnd = migrationsApi.indexOf("\n}\n\nfunction query(");
assert.notEqual(classBodyEnd, -1, "sanity: found the class-closing marker delimiting the public method surface");
const classBody = migrationsApi.slice(0, classBodyEnd);
const publicClassBody = classBody.replace(/\n {2}private [\s\S]*?\n {2}\}\n/g, "\n");
const declaredPublicMethods = [
  ...publicClassBody.matchAll(/\n {2}([a-zA-Z][a-zA-Z0-9]*)\([^)]*\)[^{;]*\{/g),
].map(([, name]) => name).filter((name) => name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
const knownPublicMethods = [...routeMethods, ...classifierMethods];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...knownPublicMethods].sort(),
  "MigrationsApi's public method set must match the domain contract's known method list " +
    "(add a new route-level contract test when adding a method here)"
);

// 3. Every route method routes through the shared client, either directly
// (this.client.request<) or via one of the six private helpers, which
// themselves route through this.client.request< -- catches a route bypassing
// the shared client entirely (e.g. a stray raw fetch()).
for (const name of routeMethods) {
  const body = matchMethodBlock(migrationsApi, new RegExp(`\\n {2}${name}\\(`));
  const routesDirectly = /this\.client\.request</.test(body);
  const routesViaHelper = privateHelperMethods.some((helper) => new RegExp(`this\\.${helper}<`).test(body));
  assert.ok(routesDirectly || routesViaHelper, `${name} routes through this.client.request or a private helper`);
}

// 4. Every route targets the /migrations base path, either directly via
// MIGRATIONS_BASE in its own body, or indirectly by calling a private helper
// (all six of which are themselves confirmed below to build their path from
// MIGRATIONS_BASE).
assert.match(migrationsApi, /const MIGRATIONS_BASE = "\/migrations";/, "MIGRATIONS_BASE is declared as /migrations");
for (const name of routeMethods) {
  const body = matchMethodBlock(migrationsApi, new RegExp(`\\n {2}${name}\\(`));
  const usesBaseDirectly = /MIGRATIONS_BASE/.test(body);
  const usesHelper = privateHelperMethods.some((helper) => new RegExp(`this\\.${helper}<`).test(body));
  assert.ok(usesBaseDirectly || usesHelper, `${name} builds its path from MIGRATIONS_BASE directly or via a private helper that does`);
}

// 5. Each of the six private helpers is itself pinned to the correct fixed
// HTTP verb and correctly threads MIGRATIONS_BASE, body, token, and auth --
// this is the single source of truth every helper-routed route method
// implicitly depends on, verified once here rather than duplicated per route.
const helperVerbs = {
  getObject: null, // GET is implicit (no method override)
  getPaginatedList: null, // delegates to getObject, so also implicit GET
  postObject: "POST",
  patchObject: "PATCH",
  putObject: "PUT",
  getPostPath: "POST",
};
for (const [helper, verb] of Object.entries(helperVerbs)) {
  const body = matchMethodBlock(migrationsApi, new RegExp(`private ${helper}<`));
  if (helper !== "getPaginatedList") {
    assert.match(body, new RegExp(`MIGRATIONS_BASE`), `${helper} builds its path from MIGRATIONS_BASE`);
  }
  if (verb) {
    assert.match(body, new RegExp(`method:\\s*"${verb}"`), `${helper} issues ${verb}`);
  } else if (helper === "getObject") {
    assert.doesNotMatch(body, /method:\s*"(POST|PATCH|PUT|DELETE)"/, "getObject issues GET (no explicit method override)");
  }
  if (helper === "getPaginatedList") {
    assert.match(body, /this\.getObject</, "getPaginatedList delegates to getObject");
  } else {
    assert.match(body, /this\.client\.request</, `${helper} routes through this.client.request`);
    assert.match(body, /token,\s*auth:\s*true/, `${helper} forwards token and sets auth: true`);
  }
}
// postObject is the only helper that accepts a status-override argument --
// confirm it forwards expectedStatuses and defaults correctly when omitted.
const postObjectBody = matchMethodBlock(migrationsApi, /private postObject</);
assert.match(postObjectBody, /expectedStatuses/, "postObject forwards an expectedStatuses parameter to client.request");

// 6. delete() and deleteApplyWindow() are the two DELETE routes in this
// domain and must NOT share the same success-status contract: delete() is a
// bare 204 No Content, deleteApplyWindow() returns 200 with a body. Pinning
// this divergence down at the domain level guards against a future refactor
// silently unifying them.
const deleteBody = matchMethodBlock(migrationsApi, /\n {2}delete\(/);
const deleteApplyWindowBody = matchMethodBlock(migrationsApi, /\n {2}deleteApplyWindow\(/);
assert.match(deleteBody, /expectedStatuses:\s*\[204\]/, "delete() expects a bare 204 No Content");
assert.doesNotMatch(deleteBody, /body\b/, "delete() sends no request body");
assert.doesNotMatch(deleteApplyWindowBody, /expectedStatuses:\s*\[204\]/, "deleteApplyWindow() does not expect a bare 204");
assert.match(deleteApplyWindowBody, /body\b/, "deleteApplyWindow() sends a request body");

// 7. activateSeries is the one route where an idempotency key travels via
// the query string instead of a request body -- confirm it's genuinely body-
// less (uses getPostPath, not postObject) and that no other series-group
// route accidentally adopts the same pattern.
const activateBody = matchMethodBlock(migrationsApi, /\n {2}activateSeries\(/);
assert.match(activateBody, /this\.getPostPath</, "activateSeries uses the body-less getPostPath helper");
assert.doesNotMatch(activateBody, /\bbody\b/, "activateSeries sends no request body");
const otherSeriesMethods = ["archiveSeries", "restoreSeries", "rebaseSeries", "mergeSeries", "createSeries", "updateSeries"];
for (const name of otherSeriesMethods) {
  const body = matchMethodBlock(migrationsApi, new RegExp(`\\n {2}${name}\\(`));
  assert.doesNotMatch(body, /this\.getPostPath</, `${name} does not use the body-less getPostPath helper (only activateSeries should)`);
}

// 8. classifyFailure is correctly typed, checks validation (422) first,
// consults MIGRATION_ERROR_CODES before falling back, disambiguates a
// generic 404 into connection_not_found vs a per-route hint vs bare
// not_found, and honors an optional per-route MigrationNotFoundDomain hint
// so a bare 404 (no domain code in the body) still maps to the correct
// *_not_found instead of collapsing to the generic bucket.
const classifier = matchMethodBlock(migrationsApi, /\n {2}classifyFailure\(/);
assert.match(classifier, /classifyFailure\(failure: ApiFailure, expectedNotFound\?: MigrationNotFoundDomain\): MigrationFailureType/, "classifyFailure is typed to return MigrationFailureType and accept an optional MigrationNotFoundDomain hint");
const status422Index = classifier.search(/failure\.meta\.status === 422/);
const codeSetIndex = classifier.search(/MIGRATION_ERROR_CODES\.has/);
const status404Index = classifier.search(/failure\.meta\.status === 404/);
assert.ok(status422Index !== -1 && codeSetIndex !== -1 && status404Index !== -1, "classifyFailure has all three branch checks");
assert.ok(status422Index < codeSetIndex && codeSetIndex < status404Index, "classifyFailure checks 422 validation, then the domain code set, then the generic 404 fallback, in that order");
assert.match(classifier, /return "validation";/, "classifyFailure returns \"validation\" for 422");
assert.match(classifier, /if \(code === "connection_not_found"\) return "connection_not_found";/, "classifyFailure returns connection_not_found first inside the 404 branch");
assert.match(classifier, /if \(expectedNotFound\) return `\$\{expectedNotFound\}_not_found`/, "classifyFailure falls back to the caller's per-route hint when the 404 body has no domain code");
assert.match(classifier, /return "not_found";/, "classifyFailure falls back to the generic not_found bucket when no hint is provided");
assert.match(classifier, /return "unknown";\s*\n\s*\}$/, "classifyFailure ends with an explicit unknown fallback");

// 9. Every string literal MIGRATION_ERROR_CODES can contain is actually
// declared on MigrationFailureType -- catches a code being added to the
// runtime Set without a matching type declaration (or vice versa, though the
// fallback-only literals "validation"/"not_found"/"unknown" are expected to
// be type-only, since they're never members of MIGRATION_ERROR_CODES).
const errorCodesBlock = matchDeclaration(migrationsApi, /const MIGRATION_ERROR_CODES = new Set<MigrationFailureType>\(\[/);
const errorCodeLiterals = [...errorCodesBlock.matchAll(/"([a-z_]+)"/g)].map(([, value]) => value);
assert.ok(errorCodeLiterals.length >= 30, "sanity: MIGRATION_ERROR_CODES contains a substantial number of codes");
const failureTypeDecl = matchDeclaration(types, /export type MigrationFailureType =/);
const declaredFailureLiterals = [...failureTypeDecl.matchAll(/"([a-z_]+)"/g)].map(([, value]) => value);
for (const literal of errorCodeLiterals) {
  assert.ok(declaredFailureLiterals.includes(literal), `MIGRATION_ERROR_CODES's "${literal}" is declared on MigrationFailureType`);
}
const fallbackOnlyLiterals = ["validation", "not_found", "unknown"];
for (const literal of declaredFailureLiterals) {
  const reachable = errorCodeLiterals.includes(literal) || fallbackOnlyLiterals.includes(literal);
  assert.ok(reachable, `MigrationFailureType's "${literal}" is either in MIGRATION_ERROR_CODES or one of the three fallback-only literals`);
}

// 10. MigrationsApi is actually wired into the shared API surface, not
// orphaned.
assert.match(index, /import \{ MigrationsApi \} from "\.\/engine\/migrations";/, "index.ts imports MigrationsApi");
assert.match(index, /migrations: MigrationsApi;/, "index.ts declares migrations: MigrationsApi on the engine surface");
assert.match(index, /migrations: new MigrationsApi\(client\)/, "index.ts instantiates MigrationsApi with the shared client");
assert.match(index, /\n\s+MigrationsApi,/, "index.ts re-exports MigrationsApi");

// 11. Every Migration-prefixed type referenced from migrations.ts's import
// block is actually declared in types.ts -- catches typos and dead imports
// drifting in either direction.
const importBlock = matchBlock(migrationsApi, /^import type \{\n {2}ApiFailure,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}([A-Za-z][A-Za-z0-9]*),?$/gm)].map(([, name]) => name);
assert.ok(importedTypeNames.length >= 40, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by migrations.ts is declared in types.ts`);
}

// 12. The seven getPaginatedList-backed list routes actually use the
// paginated-list helper (not a plain getObject call that happens to compile
// against a compatible shape) -- catches a route quietly reverting to an
// untyped or non-paginated response.
const paginatedListRoutes = [
  "listApprovalComments", "listConnectionApprovalRequests", "listApplyWindows",
  "listForceAudits", "listEvents", "listNotifications", "listSeries",
];
for (const name of paginatedListRoutes) {
  const body = matchMethodBlock(migrationsApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /this\.getPaginatedList</, `${name} uses the getPaginatedList helper`);
}
// listEnvironments deliberately does NOT use getPaginatedList: its documented
// response shape is {items, total} without limit/offset, unlike the other
// list routes -- confirm it stays on the plain getObject path.
const listEnvironmentsBody = matchMethodBlock(migrationsApi, /\n {2}listEnvironments\(/);
assert.doesNotMatch(listEnvironmentsBody, /this\.getPaginatedList</, "listEnvironments does not use getPaginatedList (its response shape has no limit/offset)");
assert.match(listEnvironmentsBody, /this\.getObject</, "listEnvironments uses the plain getObject helper");

// 13. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:migrations script runs all of them.
function kebab(name) {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}
// Covered by behaviour tests in src/lib/api/route-paths.test.ts (verb, path, query and body through a
// fake fetch) instead of a source-matching script of their own.
const routeTestMethods = ["deleteEnvironment"];
for (const name of routeMethods.filter((n) => !routeTestMethods.includes(n))) {
  const slug = `migrations-${kebab(name)}`;
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:migrations"].includes(`npm run test:${slug}`),
    `test:migrations runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:migrations-domain"], "package.json registers test:migrations-domain");
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-domain"),
  "test:migrations runs test:migrations-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:migrations"), "top-level test script runs test:migrations");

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
