import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const errorsSource = readFileSync("src/lib/api/errors.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Connections API surface. This
// checks the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/connections.md on purpose: the doc is a fragile,
// hand-maintained artifact and must not be the source of truth for whether
// the code itself is correct.

// Public network-calling route methods (the aliases -- test/create/list/get/
// update/delete/ping/heartbeat/refresh -- are thin wrappers over these and are
// covered by their own per-route contract tests).
const routeMethods = [
  "testConnection",
  "createConnection",
  "listConnections",
  "getConnection",
  "updateConnection",
  "deleteConnection",
  "pingConnection",
  "heartbeatConnection",
  "refreshConnection",
  "retryBaseline",
  "reonboardBaseline",
  "deleteCaBundle",
  "switchSslMode",
  "uploadCaBundle",
];

const aliasMethods = ["test", "create", "list", "get", "update", "delete", "ping", "heartbeat", "refresh"];

const classifierMethods = [
  "classifyTestResult",
  "classifyFailure",
  "classifyTestFailure",
  "classifyCreateFailure",
  "classifyListFailure",
  "classifyGetFailure",
  "classifyUpdateFailure",
  "classifyDeleteFailure",
  "classifyPingFailure",
  "classifyHeartbeatFailure",
  "classifyRefreshFailure",
  "classifyRetryBaselineFailure",
  "classifyReonboardBaselineFailure",
  "classifyCaBundleDeleteFailure",
  "classifyCaBundleUploadFailure",
  "classifySslModeFailure",
];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = connectionApi.match(new RegExp(`\\n {2}${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `ConnectionApi#${name} is defined exactly once`);
}

// 2. No public methods exist beyond the ones this contract knows about
// (routes + aliases + classifiers) -- catches a silent addition that never
// got a route-level test written for it. Scoped to the class body only (up
// to the "private connectionPostNoBody" boundary) so module-level helper
// functions and their call sites elsewhere in the file aren't mistaken for
// public method declarations.
const classBodyEnd = connectionApi.indexOf("private connectionPostNoBody<T>(");
assert.notEqual(classBodyEnd, -1, "sanity: found the private helper marking the end of the public method surface");
const classBody = connectionApi.slice(0, classBodyEnd);
const declaredPublicMethods = [
  ...classBody.matchAll(/\n {2}([a-zA-Z][a-zA-Z0-9]*)\([^)]*\)[^{;]*\{/g),
].map(([, name]) => name).filter((name) => name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
const knownPublicMethods = [...routeMethods, ...aliasMethods, ...classifierMethods];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...knownPublicMethods].sort(),
  "ConnectionApi's public method set must match the domain contract's known method list " +
    "(add a new route/classifier contract test when adding a method here)"
);

// 3. Every network-calling route method routes through the shared client and
// explicitly declares expectedStatuses -- catches a method silently
// defaulting to [200] when the backend actually returns something else.
for (const name of routeMethods) {
  const body = matchMethodBlock(connectionApi, new RegExp(`\\n {2}${name}\\(`));
  const routesDirectly = /this\.client\.request</.test(body);
  const routesViaHelper = /this\.connectionPostNoBody</.test(body);
  assert.ok(routesDirectly || routesViaHelper, `${name} routes through client.request() or the shared connectionPostNoBody() helper`);
  if (routesDirectly) {
    assert.match(body, /expectedStatuses:\s*\[[\d, ]+\]/, `${name} explicitly declares its expected success status(es)`);
    assert.match(body, /token: credential/, `${name} forwards the caller's credential`);
    assert.match(body, /auth: credential === undefined/, `${name} defers to the ambient token when none is passed explicitly`);
  }
}

// 4. Every route targets the /connections base path -- either directly, or
// (for ping/heartbeat/refresh/retryBaseline) via the shared connectionPostNoBody
// helper, which itself builds off CONNECTIONS_BASE.
assert.match(connectionApi, /const CONNECTIONS_BASE = "\/connections";/, "CONNECTIONS_BASE is declared as /connections");
const directPathRoutes = routeMethods.filter((name) => name !== "pingConnection" && name !== "heartbeatConnection" && name !== "refreshConnection" && name !== "retryBaseline");
for (const name of directPathRoutes) {
  const body = matchMethodBlock(connectionApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /CONNECTIONS_BASE/, `${name} builds its path from CONNECTIONS_BASE`);
}
assert.match(noBodyHelperHint(), /CONNECTIONS_BASE/, "connectionPostNoBody (shared by ping/heartbeat/refresh/retryBaseline) builds its path from CONNECTIONS_BASE");

function noBodyHelperHint() {
  return matchMethodBlock(connectionApi, /private connectionPostNoBody<T>\(/);
}

// 5. Client-side input validation happens before any network call for every
// route that takes a connectionId, a request body, or query params --
// catches a route silently skipping validation and sending an unvalidated
// UUID/body straight to the backend.
const validatedRoutes = {
  testConnection: "validateTestConnectionInput",
  createConnection: "validateCreateConnectionInput",
  listConnections: "validateListConnectionsInput",
  getConnection: "validateConnectionIdInput",
  updateConnection: "validateConnectionIdInput",
  deleteConnection: "validateConnectionIdInput",
  reonboardBaseline: "validateReonboardBaselineInput",
};
for (const [name, validatorName] of Object.entries(validatedRoutes)) {
  const body = matchMethodBlock(connectionApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, new RegExp(validatorName), `${name} calls ${validatorName} before making a network call`);
}
// ping/heartbeat/refresh/retryBaseline all go through the shared no-body
// helper, which itself validates the id -- checked once here rather than
// per-route since they share one implementation.
const noBodyHelper = matchMethodBlock(connectionApi, /private connectionPostNoBody<T>\(/);
assert.match(noBodyHelper, /validateConnectionIdInput\(connectionId\)/, "connectionPostNoBody validates connectionId for all of its callers (ping/heartbeat/refresh/retryBaseline)");

// 6. Every classifier delegates to the shared classifyConnectionFailure
// helper (or, for classifyFailure/classifyTestResult, to another classifier
// or a plain response inspection) -- catches a classifier hand-rolling its
// own status-matching logic instead of going through the single shared path.
const delegatingClassifiers = classifierMethods.filter(
  (name) => name !== "classifyTestResult" && name !== "classifyFailure"
);
for (const name of delegatingClassifiers) {
  const body = matchMethodBlock(connectionApi, new RegExp(`\\n {2}${name}\\(`));
  assert.match(body, /classifyConnectionFailure\(/, `${name} delegates to the shared classifyConnectionFailure()`);
}
const legacyClassifier = matchMethodBlock(connectionApi, /\n {2}classifyFailure\(/);
assert.match(legacyClassifier, /this\.classifyCreateFailure\(failure\)/, "classifyFailure (legacy/general-purpose) delegates to classifyCreateFailure rather than re-deriving status codes");

// 7. ConnectionApi is actually wired into the shared API surface, not orphaned.
assert.match(index, /import \{ ConnectionApi \} from "\.\/engine\/connection";/, "index.ts imports ConnectionApi");
assert.match(index, /connections: ConnectionApi;/, "index.ts declares connections: ConnectionApi on the engine surface");
assert.match(index, /connections: new ConnectionApi\(client\)/, "index.ts instantiates ConnectionApi with the shared client");
assert.match(index, /\n\s+ConnectionApi,/, "index.ts re-exports ConnectionApi");

// 8. Every ConnectionXFailureType referenced from connection.ts is actually
// declared in types.ts -- catches typos and dead imports drifting in either
// direction.
const importBlock = matchBlock(connectionApi, /^import type \{\n {2}ApiFailure,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Connection[A-Za-z]+),?$/gm)].map(
  ([, name]) => name
);
assert.ok(importedTypeNames.length >= 15, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by connection.ts is declared in types.ts`);
}

// 9. The auth failure base type is shared consistently -- every route-
// specific failure type is built from ConnectionAuthFailureType (directly or
// via Exclude<>), not a hand-copied literal union that could drift.
const routeFailureTypeNames = [
  "ConnectionTestFailureType",
  "ConnectionCreateFailureType",
  "ConnectionListFailureType",
  "ConnectionGetFailureType",
  "ConnectionUpdateFailureType",
  "ConnectionDeleteFailureType",
  "ConnectionPingFailureType",
  "ConnectionHeartbeatFailureType",
];
for (const typeName of routeFailureTypeNames) {
  const decl = matchDeclaration(types, new RegExp(`export type ${typeName} =`));
  assert.match(decl, /ConnectionAuthFailureType/, `${typeName} is built from ConnectionAuthFailureType`);
}

// 10. ConnectionFailureType (the catch-all used by the legacy classifyFailure)
// is a union of every route-specific failure type -- catches a new route
// failure type being added without being folded into the umbrella type.
const catchAllUnion = matchDeclaration(types, /export type ConnectionFailureType =/);
const allRouteFailureTypes = [
  ...routeFailureTypeNames,
  "ConnectionRefreshFailureType",
  "ConnectionRetryBaselineFailureType",
  "ConnectionReonboardBaselineFailureType",
];
for (const typeName of allRouteFailureTypes) {
  assert.match(catchAllUnion, new RegExp(`\\b${typeName}\\b`), `ConnectionFailureType includes ${typeName}`);
}

// 11. The two connections-domain type aliases actually alias what their name
// claims -- catches ConnectionRefreshFailureType/ConnectionRetryBaselineFailureType
// silently diverging into their own hand-written unions instead of staying aliases.
assert.match(types, /export type ConnectionRefreshFailureType = ConnectionPingFailureType;/, "ConnectionRefreshFailureType stays an alias of ConnectionPingFailureType");
assert.match(types, /export type ConnectionRetryBaselineFailureType = ConnectionDeleteFailureType;/, "ConnectionRetryBaselineFailureType stays an alias of ConnectionDeleteFailureType");

// 12. The lifecycle/status/provider enums referenced throughout the domain
// stay internally consistent with what ConnectionResponse actually declares.
const lifecycleUnion = matchDeclaration(types, /export type ConnectionLifecycleState =/);
for (const state of ["baseline_required", "ready"]) {
  assert.match(lifecycleUnion, new RegExp(`"${state}"`), `ConnectionLifecycleState includes "${state}"`);
}
const statusUnion = matchDeclaration(types, /export type ConnectionStatus =/);
for (const status of ["active", "sleeping", "unreachable", "degraded"]) {
  assert.match(statusUnion, new RegExp(`"${status}"`), `ConnectionStatus includes "${status}"`);
}
const providerUnion = matchDeclaration(types, /export type ConnectionCloudProvider =/);
for (const provider of ["neon", "supabase", "railway", "render", "aws_rds", "google_cloud_sql", "azure", "local", "unknown"]) {
  assert.match(providerUnion, new RegExp(`"${provider}"`), `ConnectionCloudProvider includes "${provider}"`);
}

// 13. ConnectionResponse and ConnectionBaselineState carry the fields every
// route in this domain actually returns -- catches a field being silently
// dropped from the shape while route methods still reference it.
const responseShape = matchBlock(types, /export interface ConnectionResponse \{/);
for (const field of ["id", "workspace_id", "name", "slug", "host", "port", "database", "pg_version", "cloud_provider", "status", "lifecycle_state", "last_connected_at", "keep_alive_enabled", "keep_alive_interval_seconds", "capabilities", "baseline_state", "created_at"]) {
  assert.match(responseShape, new RegExp(`${field}[:?]`), `ConnectionResponse declares ${field}`);
}
const baselineStateShape = matchBlock(types, /export interface ConnectionBaselineState \{/);
for (const field of ["lifecycle_state", "is_ready", "retry_available", "last_attempt_status", "last_error_code", "last_error", "migration_id", "migration_version"]) {
  assert.match(baselineStateShape, new RegExp(`${field}[:?]`), `ConnectionBaselineState declares ${field}`);
}

// 14. The errors.ts connections-domain detectors are all actually consumed
// by connection.ts -- an orphaned detector is dead code and a maintenance trap.
for (const name of ["isConnectionShareGuestFailure", "isConnectionKeepAliveTierFailure", "isConnectionTestFailedFailure", "isConnectionDuplicateFailure", "isConnectionNotFoundFailure"]) {
  assert.match(errorsSource, new RegExp(`export function ${name}\\(`), `errors.ts exports ${name}`);
  assert.match(connectionApi, new RegExp(`${name}\\(`), `connection.ts calls ${name}(...)`);
}

// 15. Package.json wires up a script for every route plus the domain and
// errors scripts, and the aggregate test:connections script runs all of them.
const routeScriptSlugs = [
  "connections-test",
  "connections-create",
  "connections-list",
  "connections-get",
  "connections-update",
  "connections-delete",
  "connections-ping",
  "connections-heartbeat",
  "connections-refresh",
  "connections-retry-baseline",
  "connections-reonboard-baseline",
];
for (const slug of routeScriptSlugs) {
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:connections"].includes(`npm run test:${slug}`),
    `test:connections runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:connections-errors"], "package.json registers test:connections-errors");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-errors"),
  "test:connections runs test:connections-errors"
);
assert.ok(packageJson.scripts["test:connections-domain"], "package.json registers test:connections-domain");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-domain"),
  "test:connections runs test:connections-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:connections"), "top-level test script runs test:connections");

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
