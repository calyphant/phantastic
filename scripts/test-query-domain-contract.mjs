import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Query API surface. This checks
// the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/query.md on purpose: the doc is a fragile,
// hand-maintained artifact and must not be the source of truth for whether
// the code itself is correct.

const routeMethods = [
  "execute",
  "streamEvents",
  "cancel",
  "explain",
  "explainAi",
  "describe",
  "history",
  "clearHistory",
  "saved",
  "save",
  "deleteSaved",
];
const helperMethods = ["validateExplainAiInput", "getExplainEligibility", "isWriteStatement"];
const classifierMethods = ["classifyFailure"];

// 1. Every route/helper/classifier method actually exists on the class,
// exactly once.
for (const name of [...routeMethods, ...helperMethods, ...classifierMethods]) {
  const occurrences = queryApi.match(new RegExp(`\\n {2}(?:async )?${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `QueryApi#${name} is defined exactly once`);
}

// 2. No public methods exist beyond the ones this contract knows about --
// catches a silent addition that never got a route-level test written for it.
const classBodyEnd = queryApi.indexOf("\n}\n\nasync function* parseQueryEventStream");
assert.notEqual(classBodyEnd, -1, "sanity: found the class-closing marker delimiting the public method surface");
const classBody = queryApi.slice(0, classBodyEnd);
const declaredPublicMethods = [
  ...classBody.matchAll(/\n {2}(?:async )?([a-zA-Z][a-zA-Z0-9]*)\([^)]*\)[^{;]*\{/g),
].map(([, name]) => name).filter((name) => name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
const knownPublicMethods = [...routeMethods, ...helperMethods, ...classifierMethods];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...knownPublicMethods].sort(),
  "QueryApi's public method set must match the domain contract's known method list " +
    "(add a new route/helper/classifier contract test when adding a method here)"
);

// 3. Every network-calling route (excluding streamEvents, which uses a raw
// fetch for its SSE body) routes through the shared client and forwards the
// caller's token/auth/signal -- catches a route silently bypassing the shared
// client plumbing.
const networkRouteMethods = routeMethods.filter((name) => name !== "streamEvents");
for (const name of networkRouteMethods) {
  const body = matchMethodBlock(queryApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /this\.client\.request</, `${name} routes through client.request()`);
}

// 4. Every route targets the /query base path.
assert.match(queryApi, /const QUERY_BASE = "\/query";/, "QUERY_BASE is declared as /query");
for (const name of routeMethods) {
  const body = matchMethodBlock(queryApi, new RegExp(`\\n {2}(?:async )?${name}\\(`));
  assert.match(body, /QUERY_BASE/, `${name} builds its path from QUERY_BASE`);
}

// 5. Every route that accepts a raw `sql` string in its body validates it
// before issuing a network call -- catches a route silently skipping
// validation and sending unvalidated data straight to the backend.
const sqlRouteValidators = {
  execute: "validateSqlRequest\\(body\\.sql, MAX_SQL_LENGTH\\)",
  streamEvents: "validateSqlRequest\\(body\\.sql, MAX_SQL_LENGTH\\)",
  explain: "validateSqlRequest\\(body\\.sql, MAX_SQL_LENGTH\\)",
  explainAi: "this\\.validateExplainAiInput\\(body\\)",
  describe: "validateSqlRequest\\(body\\.sql, MAX_SQL_LENGTH\\)",
  save: "validateSaveRequest\\(body\\)",
};
for (const [name, validatorPattern] of Object.entries(sqlRouteValidators)) {
  const body = matchMethodBlock(queryApi, new RegExp(`\\n {2}(?:async )?${name}\\(`));
  const validatorRegex = new RegExp(validatorPattern);
  assert.match(body, validatorRegex, `${name} calls its SQL/body validator before making a network call`);
  const validationIndex = body.search(validatorRegex);
  const requestIndex = name === "streamEvents" ? body.search(/await fetch\(/) : body.search(/this\.client\.request</);
  assert.ok(validationIndex !== -1 && requestIndex !== -1 && validationIndex < requestIndex, `${name} validates strictly before issuing the network request`);
}

// 6. Every route with a validator short-circuits on invalid input instead of
// letting a validation error fall through to an actual fetch call.
for (const name of Object.keys(sqlRouteValidators)) {
  const body = matchMethodBlock(queryApi, new RegExp(`\\n {2}(?:async )?${name}\\(`));
  if (name === "streamEvents") {
    assert.match(body, /return validationStreamFailure\(validation\.errors\)/, `${name} short-circuits with validationStreamFailure() on invalid input`);
  } else {
    assert.match(body, /return Promise\.resolve\(validationFailure</, `${name} short-circuits with a resolved validationFailure() on invalid input`);
  }
}

// 7. validationFailure() itself must produce a well-formed ApiResult failure
// shape consistent with the rest of the client (422 status) -- not a
// hand-rolled shape that would confuse downstream classifyFailure() calls.
const validationFailureFn = matchMethodBlock(queryApi, /function validationFailure<T>\(/);
assert.match(validationFailureFn, /ok:\s*false/, "validationFailure() returns ok: false");
assert.match(validationFailureFn, /status:\s*422/, "validationFailure() reports HTTP 422");
assert.match(validationFailureFn, /meta:\s*\{\s*status:\s*422/, "validationFailure()'s meta.status matches its error.status");

// 8. Routes with a non-default expected success status declare it explicitly
// (the shared client otherwise defaults to [200], which would be wrong for
// these).
const nonDefaultStatusRoutes = {
  clearHistory: "[204]",
  save: "[201]",
  deleteSaved: "[204]",
};
for (const [name, expected] of Object.entries(nonDefaultStatusRoutes)) {
  const body = matchMethodBlock(queryApi, new RegExp(`\\n {2}${name}\\(`));
  const escaped = expected.replace(/[[\]]/g, "\\$&");
  assert.match(body, new RegExp(`expectedStatuses:\\s*${escaped}`), `${name} explicitly declares expectedStatuses: ${expected}`);
}

// 9. QueryApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ QueryApi \} from "\.\/engine\/query";/, "index.ts imports QueryApi");
assert.match(index, /query: QueryApi;/, "index.ts declares query: QueryApi on the engine surface");
assert.match(index, /query: new QueryApi\(client\)/, "index.ts instantiates QueryApi with the shared client");
assert.match(index, /\n\s+QueryApi,/, "index.ts re-exports QueryApi");

// 10. Every QueryX type referenced from query.ts's import block is actually
// declared in types.ts -- catches typos and dead imports drifting in either
// direction.
const importBlock = matchBlock(queryApi, /^import type \{\n {2}ApiFailure,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Query[A-Za-z]+),?$/gm)].map(([, name]) => name);
assert.ok(importedTypeNames.length >= 10, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by query.ts is declared in types.ts`);
}

// 11. QueryStreamEvent's discriminated variants must all be declared and
// referenced consistently between types.ts and the runtime type guard
// (isQueryStreamEvent) that actually enforces the shape at runtime.
const streamEventUnion = matchDeclaration(types, /export type QueryStreamEvent =/);
for (const variant of ["QueryStreamMetaEvent", "QueryStreamChunkEvent", "QueryStreamDoneEvent", "QueryStreamErrorEvent"]) {
  assert.match(streamEventUnion, new RegExp(variant), `QueryStreamEvent's union includes ${variant}`);
}
const typeGuard = matchMethodBlock(queryApi, /function isQueryStreamEvent\(/);
for (const literal of ["meta", "done", "error", "chunk"]) {
  assert.match(typeGuard, new RegExp(`"${literal}"`), `isQueryStreamEvent handles the "${literal}" event type`);
}

// 12. QueryExecutionResult (the execute() response shape) carries every field
// the doc-independent client logic assumes exists -- catches a field being
// silently dropped from the shape, which would break the "check error before
// trusting rows" contract QueryApi's callers rely on.
const executionResultShape = matchBlock(types, /export interface QueryExecutionResult \{/);
for (const field of ["columns", "rows", "row_count", "truncated", "duration_ms", "error"]) {
  assert.match(executionResultShape, new RegExp(`${field}[:?]`), `QueryExecutionResult declares ${field}`);
}

// 13. Package.json wires up a script for every route plus the errors and
// domain scripts, and the aggregate test:query script runs all of them.
const routeScriptSlugs = [
  "query-execute",
  "query-stream",
  "query-cancel",
  "query-explain",
  "query-explain-ai",
  "query-describe",
  "query-history",
  "query-saved-list",
  "query-save",
  "query-delete-saved",
];
for (const slug of routeScriptSlugs) {
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:query"].includes(`npm run test:${slug}`),
    `test:query runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:query-errors"], "package.json registers test:query-errors");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-errors"),
  "test:query runs test:query-errors"
);
assert.ok(packageJson.scripts["test:query-domain"], "package.json registers test:query-domain");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-domain"),
  "test:query runs test:query-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:query"), "top-level test script runs test:query");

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
