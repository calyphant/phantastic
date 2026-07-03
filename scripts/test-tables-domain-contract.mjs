import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const tablesApi = readFileSync("src/lib/api/engine/tables.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Tables API surface. This checks
// the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/tables.md on purpose: the doc is a fragile,
// hand-maintained artifact and must not be the source of truth for whether
// the code itself is correct.

const routeMethods = [
  "listTables",
  "queryRows",
  "streamRows",
  "insertRow",
  "updateRow",
  "deleteRow",
  "bulkDeleteRows",
  "bulkUpdateRows",
  "undoRow",
  "getPrimaryKey",
  "claimLock",
  "releaseLock",
  "renewLock",
  "listLocks",
  "initImport",
  "importChunk",
  "completeImport",
  "exportCsv",
  "exportJson",
  "addColumn",
  "addIndex",
  "addUniqueConstraint",
  "addPolicy",
  "addImportMissingColumns",
  "createImportTable",
  "addPostImportIndexes",
  "setSensitiveColumns",
  "getSensitiveColumns",
];
const privateHelperMethods = ["schemaShortcut", "tablePath", "request", "raw"];

// 1. Every route/helper method actually exists on the class, exactly once.
for (const name of [...routeMethods, ...privateHelperMethods]) {
  const occurrences = tablesApi.match(new RegExp(`\\n {2}(?:private )?(?:async )?${name}(?:<T>)?\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `TablesApi#${name} is defined exactly once`);
}

// 2. No public methods exist beyond the ones this contract knows about --
// catches a silent addition that never got a route-level test written for it.
const classBodyEnd = tablesApi.indexOf("\n}\n\nfunction query(");
assert.notEqual(classBodyEnd, -1, "sanity: found the class-closing marker delimiting the public method surface");
const classBody = tablesApi.slice(0, classBodyEnd);
const declaredMethods = [
  ...classBody.matchAll(/\n {2}(private )?(?:async )?([a-zA-Z][a-zA-Z0-9]*)(?:<T>)?\([^)]*(?:\)[^{;(]*)?\{/g),
].map(([, isPrivate, name]) => ({ name, isPrivate: !!isPrivate })).filter(({ name }) => name !== "constructor");
const declaredPublic = [...new Set(declaredMethods.filter((m) => !m.isPrivate).map((m) => m.name))];
const declaredPrivate = [...new Set(declaredMethods.filter((m) => m.isPrivate).map((m) => m.name))];
assert.deepEqual(
  [...declaredPublic].sort(),
  [...routeMethods].sort(),
  "TablesApi's public method set must match the domain contract's known route list " +
    "(add a new route contract test when adding a method here)"
);
assert.deepEqual(
  [...declaredPrivate].sort(),
  [...privateHelperMethods].sort(),
  "TablesApi's private method set must match the domain contract's known helper list"
);

// 3. Every network-calling route (excluding streamRows/exportCsv/exportJson,
// which use the raw() fetch helper for their streamed bodies) routes through
// either the shared request() helper or the schemaShortcut() helper that
// itself wraps request() -- catches a route silently bypassing the shared
// client plumbing (auth, expectedStatuses, etc).
const rawRouteMethods = ["streamRows", "exportCsv", "exportJson"];
const schemaShortcutRouteMethods = ["addColumn", "addIndex", "addUniqueConstraint", "addPolicy"];
const directRequestRouteMethods = routeMethods.filter(
  (name) => !rawRouteMethods.includes(name) && !schemaShortcutRouteMethods.includes(name)
);
for (const name of directRequestRouteMethods) {
  const body = matchMethodBlock(tablesApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /this\.request</, `${name} routes through the shared request() helper`);
}
for (const name of schemaShortcutRouteMethods) {
  const body = matchMethodBlock(tablesApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /this\.schemaShortcut\(/, `${name} routes through the shared schemaShortcut() helper`);
}
for (const name of rawRouteMethods) {
  const body = matchMethodBlock(tablesApi, new RegExp(`\\n {2}(?:async )?${name}\\(`));
  assert.match(body, /this\.raw\(/, `${name} routes through the shared raw() fetch helper`);
}

// 4. request() itself forwards to the shared ApiClient with auth: true and
// the caller's signal -- catches the one central chokepoint silently losing
// auth wiring for every route that depends on it.
const requestHelper = matchMethodBlock(tablesApi, /private request<T>\(/);
assert.match(requestHelper, /this\.client\.request<T>\(/, "request() forwards to the shared ApiClient");
assert.match(requestHelper, /auth:\s*true/, "request() always sends auth: true");
assert.match(requestHelper, /signal/, "request() forwards the caller's signal");
assert.match(requestHelper, /expectedStatuses/, "request() forwards the caller's expectedStatuses");

// 5. raw() attaches a Bearer Authorization header from the client's access
// token when one is available -- catches the streamed-response routes
// silently sending unauthenticated requests.
const rawHelper = matchMethodBlock(tablesApi, /private raw\(/);
assert.match(rawHelper, /this\.client\.accessToken\(\)/, "raw() reads the token via the shared client's accessToken()");
assert.match(rawHelper, /Authorization.*Bearer \$\{token\}/, "raw() attaches a Bearer Authorization header when a token is available");

// 6. Every table-scoped route (i.e. every route except the connection-scoped
// import/sensitive-columns routes) builds its path via the shared
// tablePath() helper -- catches a route hand-rolling its own path and
// silently skipping encodeURIComponent on tableName.
const connectionScopedRouteMethods = [
  "listTables",
  "initImport",
  "importChunk",
  "completeImport",
  "addImportMissingColumns",
  "createImportTable",
  "addPostImportIndexes",
  "setSensitiveColumns",
  "getSensitiveColumns",
];
const tableScopedRouteMethods = routeMethods.filter(
  (name) => !connectionScopedRouteMethods.includes(name) && !schemaShortcutRouteMethods.includes(name)
);
for (const name of tableScopedRouteMethods) {
  const body = matchMethodBlock(tablesApi, new RegExp(`\\n {2}(?:async )?${name}\\(`));
  assert.match(body, /this\.tablePath\(connectionId,\s*tableName\)/, `${name} builds its path via the shared tablePath() helper`);
}
// The schema-shortcut routes (addColumn/addIndex/addUniqueConstraint/addPolicy)
// are table-scoped too, but indirectly -- they delegate to schemaShortcut(),
// which is the one that actually calls tablePath(). Verified separately in
// check 3 (schemaShortcut() routing) and here directly on the helper.
assert.match(
  matchMethodBlock(tablesApi, /private schemaShortcut\(/),
  /this\.tablePath\(connectionId,\s*tableName\)/,
  "schemaShortcut() builds its path via the shared tablePath() helper"
);
const tablePathHelper = matchMethodBlock(tablesApi, /private tablePath\(/);
assert.match(tablePathHelper, /encodeURIComponent\(connectionId\)/, "tablePath() encodes connectionId");
assert.match(tablePathHelper, /encodeURIComponent\(tableName\)/, "tablePath() encodes tableName");

// 7. Every connection-scoped route builds its path from TABLES_BASE plus an
// encoded connectionId directly (not via tablePath(), which also encodes a
// tableName these routes don't have).
assert.match(tablesApi, /const TABLES_BASE = "\/tables";/, "TABLES_BASE is declared as /tables");
for (const name of connectionScopedRouteMethods) {
  const body = matchMethodBlock(tablesApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /\$\{TABLES_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}/, `${name} builds its path from TABLES_BASE plus an encoded connectionId`);
}

// 8. Routes with a non-default expected success status declare it
// explicitly (the shared request() helper otherwise takes whatever
// expectedStatuses the caller passes -- this catches a route silently
// passing the wrong array for its documented status).
const nonDefaultStatusRoutes = {
  insertRow: "[201]",
  importChunk: "[202]",
};
for (const [name, expected] of Object.entries(nonDefaultStatusRoutes)) {
  const body = matchMethodBlock(tablesApi, new RegExp(`\\n {2}${name}\\(`));
  const escaped = expected.replace(/[[\]]/g, "\\$&");
  assert.match(body, new RegExp(`${escaped}`), `${name} explicitly requests expectedStatuses: ${expected}`);
}

// 9. pkValue-accepting routes all accept the same string | number | boolean
// union and encode it identically -- catches one lock/row route silently
// narrowing its accepted pkValue type or skipping encodeURIComponent.
const pkValueRouteMethods = ["updateRow", "deleteRow", "undoRow", "claimLock", "releaseLock", "renewLock"];
for (const name of pkValueRouteMethods) {
  const body = matchMethodBlock(tablesApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /pkValue:\s*string \| number \| boolean/, `${name} accepts pkValue: string | number | boolean`);
  assert.match(body, /encodeURIComponent\(String\(pkValue\)\)/, `${name} encodes pkValue via encodeURIComponent(String(pkValue))`);
}

// 10. TablesApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ TablesApi \} from "\.\/engine\/tables";/, "index.ts imports TablesApi");
assert.match(index, /tables:\s*TablesApi;/, "index.ts declares tables: TablesApi on the engine surface");
assert.match(index, /tables:\s*new TablesApi\(client\)/, "index.ts instantiates TablesApi with the shared client");
assert.match(index, /\n\s+TablesApi,/, "index.ts re-exports TablesApi");

// 11. Every TableX type referenced from tables.ts's import block is actually
// declared in types.ts -- catches typos and dead imports drifting in either
// direction.
const importBlock = matchBlock(tablesApi, /^import type \{\n {2}ApiResult,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Table[A-Za-z]+),?$/gm)].map(([, name]) => name);
assert.ok(importedTypeNames.length >= 20, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by tables.ts is declared in types.ts`);
}

// 12. query() -- the shared query-string helper used by every route that
// takes params -- drops undefined/null values (not empty strings, unlike
// query.ts's variant) so callers passing e.g. `schema_name: undefined` never
// send a literal "undefined" query param.
const queryHelper = matchMethodBlock(tablesApi, /function query\(/);
assert.match(queryHelper, /value === undefined \|\| value === null/, "query() filters out undefined/null param values");
assert.match(queryHelper, /new URLSearchParams\(\)/, "query() builds its string via URLSearchParams (correct escaping)");
assert.match(queryHelper, /text \? `\?\$\{text\}` : ""/, "query() returns an empty string (no bare '?') when there are no params");

// 13. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:tables script runs all of them.
const routeScriptSlugs = [
  "tables-list-tables",
  "tables-query-rows",
  "tables-stream-rows",
  "tables-insert-row",
  "tables-update-row",
  "tables-delete-row",
  "tables-bulk-delete-rows",
  "tables-bulk-update-rows",
  "tables-undo-row",
  "tables-get-primary-key",
  "tables-claim-lock",
  "tables-release-lock",
  "tables-renew-lock",
  "tables-list-locks",
  "tables-init-import",
  "tables-import-chunk",
  "tables-complete-import",
  "tables-export-csv",
  "tables-export-json",
  "tables-add-column",
  "tables-add-index",
  "tables-add-unique-constraint",
  "tables-add-policy",
  "tables-add-import-missing-columns",
  "tables-create-import-table",
  "tables-add-post-import-indexes",
  "tables-set-sensitive-columns",
  "tables-get-sensitive-columns",
];
for (const slug of routeScriptSlugs) {
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:tables"].includes(`npm run test:${slug}`),
    `test:tables runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:tables-domain"], "package.json registers test:tables-domain");
assert.ok(
  packageJson.scripts["test:tables"].includes("npm run test:tables-domain"),
  "test:tables runs test:tables-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:tables"), "top-level test script runs test:tables");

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
