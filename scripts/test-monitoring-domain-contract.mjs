import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const monitoringApi = readFileSync("src/lib/api/platform/monitoring.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Whole-domain correctness contract for the Monitoring API surface. This
// checks the implementation's internal consistency and wiring -- it does not
// reference src/docs/api/monitoring.md on purpose: the doc is a fragile,
// hand-maintained artifact and must not be the source of truth for whether
// the code itself is correct.

// Public network-calling route methods -- every one of these has its own
// per-route contract test.
const routeMethods = [
  "getOverview",
  "listTables",
  "listIndexes",
  "listQueries",
  "listLocks",
  "getConnections",
  "getCache",
  "listBloat",
  "listReplication",
  "getXid",
  "listVacuum",
  "listTransactions",
  "listSeqScans",
  "getCheckpoints",
  "getTempFiles",
  "getHealthReport",
  "getHistory",
  "createRecommendations",
  "applyRecommendation",
];

// 1. Every route method actually exists on the class, exactly once.
for (const name of routeMethods) {
  const occurrences = monitoringApi.match(new RegExp(`\\n {2}${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `MonitoringApi#${name} is defined exactly once`);
}

// 2. No public methods exist beyond the ones this contract knows about --
// catches a silent addition that never got a route-level test written for
// it. Scoped to the class body only (up to the "private get<T>" boundary)
// so module-level helper functions aren't mistaken for public methods.
const classBodyEnd = monitoringApi.indexOf("private get<T>(");
assert.notEqual(classBodyEnd, -1, "sanity: found the private helper marking the end of the public method surface");
const classBody = monitoringApi.slice(0, classBodyEnd);
const declaredPublicMethods = [
  ...classBody.matchAll(/\n {2}([a-zA-Z][a-zA-Z0-9]*)\([^)]*\)[^{;]*\{/g),
].map(([, name]) => name).filter((name) => name !== "constructor");
const uniqueDeclared = [...new Set(declaredPublicMethods)];
assert.deepEqual(
  [...uniqueDeclared].sort(),
  [...routeMethods].sort(),
  "MonitoringApi's public method set must match the domain contract's known method list " +
    "(add a new route contract test when adding a method here)"
);

// 3. Every route method routes through the shared get()/post() helper and
// forwards connectionId as its first argument -- catches a route bypassing
// the shared client wiring (auth, base path, encoding) with an ad-hoc call.
for (const name of routeMethods) {
  const body = matchMethodBlock(monitoringApi, new RegExp(`\\n {2}${name}\\(`));
  const routesViaGet = /this\.get</.test(body);
  const routesViaPost = /this\.post</.test(body);
  assert.ok(routesViaGet || routesViaPost, `${name} routes through the shared get() or post() helper`);
  assert.match(body, /\(\s*connectionId,/, `${name} forwards connectionId as the first argument to the shared helper`);
}

// 4. The two shared network helpers (get/post) both declare expectedStatuses,
// forward the caller's token, and default to the ambient token when none is
// passed -- catches either helper silently drifting from the other's auth
// contract.
for (const helperName of ["get", "post"]) {
  const helper = matchMethodBlock(monitoringApi, new RegExp(`private ${helperName}<T>\\(`));
  assert.match(helper, /expectedStatuses:\s*\[200\]/, `shared ${helperName}() helper expects 200`);
  assert.match(helper, /token,/, `shared ${helperName}() helper forwards the caller's token`);
  assert.match(helper, /auth:\s*token === undefined/, `shared ${helperName}() helper defers to the ambient token when none is passed explicitly`);
  assert.match(
    helper,
    /\$\{MONITORING_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\$\{path\}/,
    `shared ${helperName}() helper builds its path from MONITORING_BASE and encodes connectionId`
  );
}
assert.match(monitoringApi, /const MONITORING_BASE = "\/monitoring";/, "MONITORING_BASE is declared as /monitoring");

// 5. The get() helper issues GET and the post() helper issues POST -- catches
// the two helpers being accidentally swapped.
const getHelper = matchMethodBlock(monitoringApi, /private get<T>\(/);
assert.match(getHelper, /method:\s*"GET"/, "get() helper issues GET");
const postHelper = matchMethodBlock(monitoringApi, /private post<T>\(/);
assert.match(postHelper, /method:\s*"POST"/, "post() helper issues POST");

// 6. The query() serializer omits nullish/empty values and URL-encodes via
// URLSearchParams -- every param-taking route depends on this behaving
// correctly, so it is worth pinning directly.
const querySerializer = matchFunctionBlock(monitoringApi, /function query\(params: object\): string \{/);
assert.match(querySerializer, /new URLSearchParams\(\)/, "query() builds params via URLSearchParams (correct encoding)");
assert.match(querySerializer, /value !== undefined && value !== null && value !== ""/, "query() omits undefined/null/empty-string values");

// 7. MonitoringApi is actually wired into the shared API surface, not
// orphaned.
assert.match(index, /import \{ MonitoringApi \} from "\.\/platform\/monitoring";/, "index.ts imports MonitoringApi");
assert.match(index, /monitoring: MonitoringApi;/, "index.ts declares monitoring: MonitoringApi on the platform surface");
assert.match(index, /monitoring: new MonitoringApi\(client\)/, "index.ts instantiates MonitoringApi with the shared client");

// 8. Every Monitoring* type imported by monitoring.ts is actually declared
// in types.ts -- catches typos and dead imports drifting in either
// direction.
const importBlock = matchBlock(monitoringApi, /^import type \{\n {2}ApiResult,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}(Monitoring[A-Za-z]+),?$/gm)].map(
  ([, name]) => name
);
assert.ok(importedTypeNames.length >= 15, "sanity: import block parsed a substantial type list");
for (const typeName of importedTypeNames) {
  const declared = new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types);
  assert.ok(declared, `${typeName} imported by monitoring.ts is declared in types.ts`);
}

// 9. Every route-level metric type referenced by a "list" route is an array
// element type wrapped in MonitoringRestrictedEnvelope<T[]> at the call
// site -- catches a list route accidentally returning a bare object instead
// of an array-shaped restricted envelope.
const listRouteMetricTypes = {
  listTables: "MonitoringTableMetric",
  listIndexes: "MonitoringIndexMetric",
  listQueries: "MonitoringQueryMetric",
  listLocks: "MonitoringLockMetric",
  listBloat: "MonitoringBloatMetric",
  listReplication: "MonitoringReplicationMetric",
  listVacuum: "MonitoringVacuumMetric",
  listTransactions: "MonitoringTransactionMetric",
  listSeqScans: "MonitoringSeqScanMetric",
};
for (const [methodName, typeName] of Object.entries(listRouteMetricTypes)) {
  const body = matchMethodBlock(monitoringApi, new RegExp(`\\n {2}${methodName}\\(`));
  assert.match(
    body,
    new RegExp(`MonitoringRestrictedEnvelope<${typeName}\\[\\]>`),
    `${methodName} returns MonitoringRestrictedEnvelope<${typeName}[]> (array-shaped, not a bare object)`
  );
}

// 10. Every "get" (singular-resource) route that is privilege-gated returns
// a non-array MonitoringRestrictedEnvelope<T> -- catches a singular route
// accidentally wrapping its payload in an array.
const singularRestrictedRouteTypes = {
  getConnections: "MonitoringConnectionsMetric",
  getCache: "MonitoringCacheMetric",
  getXid: "MonitoringXidMetric",
  getCheckpoints: "MonitoringCheckpointsMetric",
  getTempFiles: "MonitoringTempFilesMetric",
};
for (const [methodName, typeName] of Object.entries(singularRestrictedRouteTypes)) {
  const body = matchMethodBlock(monitoringApi, new RegExp(`\\n {2}${methodName}\\(`));
  assert.match(
    body,
    new RegExp(`MonitoringRestrictedEnvelope<${typeName}>(?!\\[)`),
    `${methodName} returns MonitoringRestrictedEnvelope<${typeName}> (single object, not array-wrapped)`
  );
}

// 11. getOverview, getHealthReport, and getHistory are NOT restricted-role
// envelopes (they are always available at some level, or gate at the plan
// layer instead) -- catches these three routes drifting onto the
// per-metric privilege-gated shape by mistake.
for (const methodName of ["getOverview", "getHealthReport", "getHistory"]) {
  const body = matchMethodBlock(monitoringApi, new RegExp(`\\n {2}${methodName}\\(`));
  assert.doesNotMatch(body, /MonitoringRestrictedEnvelope/, `${methodName} does not use the privilege-restricted envelope shape`);
}

// 12. The apply-recommendation response is a discriminated union on
// syntax_valid, and the union's members both carry migration_id -- catches
// the union collapsing to a single shape or losing its discriminant field.
const applyResponseUnion = matchDeclaration(types, /export type MonitoringApplyRecommendationResponse =/);
assert.match(applyResponseUnion, /MonitoringApplyRecommendationSuccess/, "MonitoringApplyRecommendationResponse includes the success member");
assert.match(applyResponseUnion, /MonitoringApplyRecommendationSyntaxFailure/, "MonitoringApplyRecommendationResponse includes the syntax-failure member");
const successShape = matchBlock(types, /export interface MonitoringApplyRecommendationSuccess \{/);
assert.match(successShape, /syntax_valid:\s*true/, "MonitoringApplyRecommendationSuccess pins syntax_valid to the literal true");
assert.match(successShape, /migration_id:\s*string/, "MonitoringApplyRecommendationSuccess declares migration_id");
const failureShape = matchBlock(types, /export interface MonitoringApplyRecommendationSyntaxFailure \{/);
assert.match(failureShape, /syntax_valid:\s*false/, "MonitoringApplyRecommendationSyntaxFailure pins syntax_valid to the literal false");
assert.match(failureShape, /migration_id:\s*string/, "MonitoringApplyRecommendationSyntaxFailure declares migration_id");

// 13. MonitoringHealthStatus underpins every status-bearing field across the
// health report shapes (gauge, finding, category score, status counts) --
// catches one of those shapes hand-rolling its own status literal union
// that drifts from the canonical one.
const healthStatusUnion = matchDeclaration(types, /export type MonitoringHealthStatus =/);
for (const status of ["healthy", "warning", "critical", "unknown"]) {
  assert.match(healthStatusUnion, new RegExp(`"${status}"`), `MonitoringHealthStatus includes "${status}"`);
}
for (const shapeName of ["MonitoringHealthGauge", "MonitoringCategoryScore"]) {
  const shape = matchBlock(types, new RegExp(`export interface ${shapeName} \\{`));
  assert.match(shape, /status:\s*MonitoringHealthStatus/, `${shapeName}.status is typed as MonitoringHealthStatus`);
}
// Findings only ever carry non-healthy, non-unknown statuses (only degraded
// states produce a finding).
const findingShape = matchBlock(types, /export interface MonitoringHealthFinding \{/);
assert.match(
  findingShape,
  /status:\s*Exclude<MonitoringHealthStatus,\s*"healthy"\s*\|\s*"unknown">/,
  "MonitoringHealthFinding.status excludes healthy/unknown (a finding only exists for a non-healthy metric)"
);

// 14. Package.json wires up a script for every route plus the domain script,
// and the aggregate test:monitoring script runs all of them, and the
// top-level test script runs test:monitoring.
const routeScriptSlugs = [
  "monitoring-overview",
  "monitoring-tables",
  "monitoring-indexes",
  "monitoring-queries",
  "monitoring-locks",
  "monitoring-connections",
  "monitoring-cache",
  "monitoring-bloat",
  "monitoring-replication",
  "monitoring-xid",
  "monitoring-vacuum",
  "monitoring-transactions",
  "monitoring-seq-scans",
  "monitoring-checkpoints",
  "monitoring-temp-files",
  "monitoring-health-report",
  "monitoring-history",
  "monitoring-recommendations",
  "monitoring-recommendations-apply",
];
for (const slug of routeScriptSlugs) {
  assert.ok(packageJson.scripts[`test:${slug}`], `package.json registers test:${slug}`);
  assert.ok(
    packageJson.scripts["test:monitoring"].includes(`npm run test:${slug}`),
    `test:monitoring runs test:${slug}`
  );
}
assert.ok(packageJson.scripts["test:monitoring-domain"], "package.json registers test:monitoring-domain");
assert.ok(
  packageJson.scripts["test:monitoring"].includes("npm run test:monitoring-domain"),
  "test:monitoring runs test:monitoring-domain"
);
assert.ok(packageJson.scripts.test.includes("npm run test:monitoring"), "top-level test script runs test:monitoring");

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchFunctionBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing function start: ${startPattern}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `Missing function body: ${startPattern}`);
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
