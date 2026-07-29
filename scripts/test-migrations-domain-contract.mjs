import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const docs = readFileSync("src/docs/api/migrations.md", "utf8");
const migrationsApi = readFileSync("src/lib/api/engine/migrations.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const documentedRoutes = parseDocumentedRoutes(docs);

const workerOnlyRoutes = new Map([
  ["POST /{connection_id}/notifications/claim", "worker notification leasing, not a browser route"],
  [
    "POST /{connection_id}/notifications/{notification_id}/sent",
    "worker delivery transition, not a browser route",
  ],
  [
    "POST /{connection_id}/notifications/{notification_id}/failed",
    "worker delivery transition, not a browser route",
  ],
]);

const browserRouteContracts = [
  route(
    "GET /{connection_id}",
    "list",
    "list",
    "MigrationResponse[]",
    "GET",
    "`${MIGRATIONS_BASE}/${connectionId}${query(params)}`"
  ),
  route(
    "GET /{connection_id}/apply-status",
    "applyStatus",
    "apply-status",
    "MigrationApplyStatusResponse",
    "GET",
    "`${MIGRATIONS_BASE}/${connectionId}/apply-status`"
  ),
  route(
    "POST /{connection_id}/validate",
    "validate",
    "validate",
    "ValidateMigrationResponse",
    "POST",
    "`${MIGRATIONS_BASE}/${connectionId}/validate`"
  ),
  route(
    "GET /{connection_id}/conflicts",
    "conflicts",
    "conflicts",
    "MigrationConflictsResponse",
    "GET",
    "`${MIGRATIONS_BASE}/${connectionId}/conflicts`"
  ),
  route(
    "POST /{connection_id}",
    "create",
    "create",
    "MigrationResponse",
    "POST",
    "`${MIGRATIONS_BASE}/${connectionId}`",
    { expectedStatuses: [201] }
  ),
  route(
    "GET /{connection_id}/{migration_id}",
    "get",
    "get",
    "MigrationResponse",
    "GET",
    "`${MIGRATIONS_BASE}/${connectionId}/${migrationId}`"
  ),
  route(
    "DELETE /{connection_id}/{migration_id}",
    "delete",
    "delete",
    "void",
    "DELETE",
    "`${MIGRATIONS_BASE}/${connectionId}/${migrationId}`",
    { expectedStatuses: [204] }
  ),
  route(
    "POST /{connection_id}/{migration_id}/apply",
    "apply",
    "apply",
    "MigrationResponse",
    "POST",
    "`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/apply`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/rollback",
    "rollback",
    "rollback",
    "MigrationResponse",
    "POST",
    "`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/rollback`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/resolve",
    "resolve",
    "resolve",
    "ResolveMigrationResponse",
    "POST",
    "`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/resolve`"
  ),
  route(
    "POST /{connection_id}/apply-all",
    "applyAll",
    "apply-all",
    "MigrationResponse[]",
    "POST",
    "`${MIGRATIONS_BASE}/${connectionId}/apply-all`"
  ),
  route(
    "GET /{connection_id}/{migration_id}/export",
    "export",
    "export",
    "ExportMigrationResponse",
    "GET",
    "`${MIGRATIONS_BASE}/${connectionId}/${migrationId}/export`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/approval-requests",
    "createApprovalRequest",
    "create-approval-request",
    "MigrationApprovalRequestResponse",
    "POST",
    "`${connectionId}/${migrationId}/approval-requests`",
    { expectedStatuses: [201] }
  ),
  route(
    "GET /{connection_id}/{migration_id}/approval-status",
    "approvalStatus",
    "approval-status",
    "MigrationApprovalStatusResponse",
    "GET",
    "`${connectionId}/${migrationId}/approval-status`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/approval-reviews",
    "reviewApproval",
    "review-approval",
    "MigrationApprovalStatusResponse",
    "POST",
    "`${connectionId}/${migrationId}/approval-reviews`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/approval-cancel",
    "cancelApproval",
    "cancel-approval",
    "MigrationApprovalStatusResponse",
    "POST",
    "`${connectionId}/${migrationId}/approval-cancel`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/approval-comments",
    "addApprovalComment",
    "add-approval-comment",
    "MigrationApprovalCommentResponse",
    "POST",
    "`${connectionId}/${migrationId}/approval-comments`",
    { expectedStatuses: [201] }
  ),
  route(
    "GET /{connection_id}/{migration_id}/approval-comments",
    "listApprovalComments",
    "list-approval-comments",
    "MigrationApprovalCommentResponse",
    "GET",
    "`${connectionId}/${migrationId}/approval-comments${query(params)}`"
  ),
  route(
    "GET /{connection_id}/approval-requests",
    "listConnectionApprovalRequests",
    "list-connection-approval-requests",
    "MigrationApprovalRequestResponse",
    "GET",
    "`${connectionId}/approval-requests${query(params)}`"
  ),
  route(
    "GET /{connection_id}/apply-windows",
    "listApplyWindows",
    "list-apply-windows",
    "MigrationApplyWindowResponse",
    "GET",
    "`${connectionId}/apply-windows${query(params)}`"
  ),
  route(
    "POST /{connection_id}/apply-windows",
    "createApplyWindow",
    "create-apply-window",
    "MigrationApplyWindowResponse",
    "POST",
    "`${connectionId}/apply-windows`",
    { expectedStatuses: [201] }
  ),
  route(
    "PATCH /{connection_id}/apply-windows/{window_id}",
    "updateApplyWindow",
    "update-apply-window",
    "MigrationApplyWindowResponse",
    "PATCH",
    "`${connectionId}/apply-windows/${windowId}`"
  ),
  route(
    "DELETE /{connection_id}/apply-windows/{window_id}",
    "deleteApplyWindow",
    "delete-apply-window",
    "MigrationApplyWindowDeleteResponse",
    "DELETE",
    "`${MIGRATIONS_BASE}/${connectionId}/apply-windows/${windowId}`"
  ),
  route(
    "GET /{connection_id}/force-audits",
    "listForceAudits",
    "list-force-audits",
    "MigrationForceAuditResponse",
    "GET",
    "`${connectionId}/force-audits${query(params)}`"
  ),
  route(
    "PATCH /{connection_id}/force-audits/{audit_id}/retention",
    "updateForceAuditRetention",
    "update-force-audit-retention",
    "MigrationRetentionResponse",
    "PATCH",
    "`${connectionId}/force-audits/${auditId}/retention`"
  ),
  route(
    "GET /{connection_id}/events",
    "listEvents",
    "list-events",
    "MigrationEventResponse",
    "GET",
    "`${connectionId}/events${query(params)}`"
  ),
  route(
    "PATCH /{connection_id}/events/{event_id}/retention",
    "updateEventRetention",
    "update-event-retention",
    "MigrationRetentionResponse",
    "PATCH",
    "`${connectionId}/events/${eventId}/retention`"
  ),
  route(
    "GET /{connection_id}/governance-policy",
    "getGovernancePolicy",
    "get-governance-policy",
    "MigrationGovernancePolicyGetResponse",
    "GET",
    "`${connectionId}/governance-policy${query(params)}`"
  ),
  route(
    "PUT /{connection_id}/governance-policy",
    "updateGovernancePolicy",
    "update-governance-policy",
    "MigrationGovernancePolicyResponse",
    "PUT",
    "`${connectionId}/governance-policy${query(params)}`"
  ),
  route(
    "GET /{connection_id}/notifications",
    "listNotifications",
    "list-notifications",
    "MigrationNotificationResponse",
    "GET",
    "`${connectionId}/notifications${query(params)}`"
  ),
  route(
    "POST /{connection_id}/notifications/dispatch",
    "dispatchNotifications",
    "dispatch-notifications",
    "MigrationNotificationDispatchResponse",
    "POST",
    "`${connectionId}/notifications/dispatch`"
  ),
  route(
    "POST /{connection_id}/notifications/{notification_id}/retry",
    "retryNotification",
    "retry-notification",
    "MigrationNotificationResponse",
    "POST",
    "`${connectionId}/notifications/${notificationId}/retry`"
  ),
  route(
    "POST /{connection_id}/notifications/{notification_id}/dead-letter",
    "deadLetterNotification",
    "dead-letter-notification",
    "MigrationNotificationResponse",
    "POST",
    "`${connectionId}/notifications/${notificationId}/dead-letter`"
  ),
  route(
    "POST /{connection_id}/notifications/{notification_id}/cancel",
    "cancelNotification",
    "cancel-notification",
    "MigrationNotificationResponse",
    "POST",
    "`${connectionId}/notifications/${notificationId}/cancel`"
  ),
  route(
    "GET /environments",
    "listEnvironments",
    "list-environments",
    "MigrationEnvironmentListResponse",
    "GET",
    '"environments"'
  ),
  route(
    "POST /environments",
    "createEnvironment",
    "create-environment",
    "MigrationEnvironmentResponse",
    "POST",
    '"environments"',
    { expectedStatuses: [201] }
  ),
  route(
    "PATCH /environments/{environment_id}",
    "updateEnvironment",
    "update-environment",
    "MigrationEnvironmentResponse",
    "PATCH",
    "`environments/${environmentId}`"
  ),
  route(
    "POST /{source_connection_id}/series/{series_id}/promotion-runs",
    "createPromotionRun",
    "create-promotion-run",
    "MigrationPromotionRunResponse",
    "POST",
    "`${sourceConnectionId}/series/${seriesId}/promotion-runs`",
    { expectedStatuses: [201] }
  ),
  route(
    "POST /promotion-runs/{promotion_run_id}/drift-check",
    "runDriftCheck",
    "run-drift-check",
    "MigrationPromotionRunResponse",
    "POST",
    "`promotion-runs/${promotionRunId}/drift-check`"
  ),
  route(
    "GET /promotion-runs/{promotion_run_id}",
    "getPromotionRun",
    "get-promotion-run",
    "MigrationPromotionRunResponse",
    "GET",
    "`promotion-runs/${promotionRunId}`"
  ),
  route(
    "POST /promotion-runs/{promotion_run_id}/import",
    "importPromotionRun",
    "import-promotion-run",
    "MigrationPromotionRunResponse",
    "POST",
    "`promotion-runs/${promotionRunId}/import`"
  ),
  route(
    "POST /promotion-runs/{promotion_run_id}/apply",
    "applyPromotionRun",
    "apply-promotion-run",
    "MigrationPromotionRunResponse",
    "POST",
    "`promotion-runs/${promotionRunId}/apply`"
  ),
  route(
    "POST /promotion-runs/{promotion_run_id}/cancel",
    "cancelPromotionRun",
    "cancel-promotion-run",
    "MigrationPromotionRunResponse",
    "POST",
    "`promotion-runs/${promotionRunId}/cancel`"
  ),
  route(
    "GET /promotion-runs/{promotion_run_id}/bundle",
    "getPromotionBundle",
    "get-promotion-bundle",
    "MigrationPromotionBundleResponse",
    "GET",
    "`promotion-runs/${promotionRunId}/bundle`"
  ),
  route(
    "GET /{connection_id}/series",
    "listSeries",
    "list-series",
    "MigrationSeriesResponse",
    "GET",
    "`${connectionId}/series${query(params)}`"
  ),
  route(
    "GET /{connection_id}/series/tree",
    "getSeriesTree",
    "get-series-tree",
    "MigrationSeriesTreeResponse",
    "GET",
    "`${connectionId}/series/tree${query(params)}`"
  ),
  route(
    "POST /{connection_id}/series",
    "createSeries",
    "create-series",
    "MigrationSeriesResponse",
    "POST",
    "`${connectionId}/series`",
    { expectedStatuses: [201] }
  ),
  route(
    "GET /{connection_id}/series/{series_id}",
    "getSeries",
    "get-series",
    "MigrationSeriesResponse",
    "GET",
    "`${connectionId}/series/${seriesId}`"
  ),
  route(
    "PATCH /{connection_id}/series/{series_id}",
    "updateSeries",
    "update-series",
    "MigrationSeriesResponse",
    "PATCH",
    "`${connectionId}/series/${seriesId}`"
  ),
  route(
    "POST /{connection_id}/series/{series_id}/activate",
    "activateSeries",
    "activate-series",
    "MigrationSeriesActivateResponse",
    "POST",
    "`${connectionId}/series/${seriesId}/activate${query({ idempotency_key: idempotencyKey })}`"
  ),
  route(
    "POST /{connection_id}/series/{series_id}/archive",
    "archiveSeries",
    "archive-series",
    "MigrationSeriesResponse",
    "POST",
    "`${connectionId}/series/${seriesId}/archive`"
  ),
  route(
    "POST /{connection_id}/series/{series_id}/restore",
    "restoreSeries",
    "restore-series",
    "MigrationSeriesResponse",
    "POST",
    "`${connectionId}/series/${seriesId}/restore`"
  ),
  route(
    "GET /{connection_id}/series/{source_series_id}/compare/{target_series_id}",
    "compareSeries",
    "compare-series",
    "MigrationSeriesCompareResponse",
    "GET",
    "`${connectionId}/series/${sourceSeriesId}/compare/${targetSeriesId}`"
  ),
  route(
    "POST /{connection_id}/series/{source_series_id}/rebase",
    "rebaseSeries",
    "rebase-series",
    "MigrationSeriesOperationResponse",
    "POST",
    "`${connectionId}/series/${sourceSeriesId}/rebase`"
  ),
  route(
    "POST /{connection_id}/series/{source_series_id}/merge",
    "mergeSeries",
    "merge-series",
    "MigrationSeriesOperationResponse",
    "POST",
    "`${connectionId}/series/${sourceSeriesId}/merge`"
  ),
  route(
    "POST /{connection_id}/series/{series_id}/simulate",
    "simulateSeries",
    "simulate-series",
    "MigrationSeriesSimulationResponse",
    "POST",
    "`${connectionId}/series/${seriesId}/simulate`"
  ),
  route(
    "GET /{connection_id}/admin/diagnostics",
    "diagnostics",
    "diagnostics",
    "MigrationDiagnosticsResponse",
    "GET",
    "`${connectionId}/admin/diagnostics`"
  ),
  route(
    "GET /{connection_id}/{migration_id}/conflict-diff",
    "conflictDiff",
    "conflict-diff",
    "MigrationConflictDiffResponse",
    "GET",
    "`${connectionId}/${migrationId}/conflict-diff${query(params)}`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/explain-conflicts",
    "explainConflicts",
    "explain-conflicts",
    "MigrationExplainConflictsResponse",
    "POST",
    "`${connectionId}/${migrationId}/explain-conflicts`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/split",
    "split",
    "split",
    "MigrationSplitResponse",
    "POST",
    "`${connectionId}/${migrationId}/split`"
  ),
  route(
    "POST /{connection_id}/{migration_id}/suggest-rename-resolution",
    "suggestRenameResolution",
    "suggest-rename-resolution",
    "MigrationSuggestRenameResolutionResponse",
    "POST",
    "`${connectionId}/${migrationId}/suggest-rename-resolution`"
  ),
];

assert.equal(
  documentedRoutes.length,
  64,
  "the migrations API doc exposes exactly 64 route headings"
);
assert.equal(
  browserRouteContracts.length,
  61,
  "the browser API contract tracks exactly 61 browser-facing routes"
);
assert.equal(
  workerOnlyRoutes.size,
  3,
  "exactly three documented migration routes are worker-only exclusions"
);

const documentedRouteSet = new Set(documentedRoutes);
const browserRouteSet = new Set(browserRouteContracts.map(({ documented }) => documented));
for (const contract of browserRouteContracts) {
  assert.ok(
    documentedRouteSet.has(contract.documented),
    `${contract.documented} is documented in src/docs/api/migrations.md`
  );
}
for (const [documented, reason] of workerOnlyRoutes) {
  assert.ok(
    documentedRouteSet.has(documented),
    `${documented} remains a documented worker-only route (${reason})`
  );
}
assert.deepEqual(
  [...documentedRouteSet].sort(),
  [...browserRouteSet, ...workerOnlyRoutes.keys()].sort(),
  "every documented migration route is either browser-facing or explicitly excluded as worker-only"
);

for (const contract of browserRouteContracts) {
  const method = matchMethodBlock(migrationsApi, new RegExp(`\\n {2}${contract.method}\\(`));
  assert.equal(
    (migrationsApi.match(new RegExp(`\\n {2}${contract.method}\\(`, "g")) ?? []).length,
    1,
    `MigrationsApi#${contract.method} is defined exactly once`
  );
  assert.ok(
    method.includes(contract.pathFragment),
    `${contract.method} builds the documented ${contract.documented} path`
  );
  assert.match(
    method,
    new RegExp(
      `(?:this\\.client\\.request|this\\.(?:getObject|getPaginatedList|postObject|patchObject|putObject|getPostPath))<${escapeRegExp(contract.responseType)}`
    ),
    `${contract.method} returns ${contract.responseType}`
  );
  if (contract.verb === "GET") {
    assert.ok(usesVerb(method, "GET"), `${contract.method} issues GET without a mutation verb`);
  } else {
    assert.ok(usesVerb(method, contract.verb), `${contract.method} issues ${contract.verb}`);
  }
  if (contract.expectedStatuses) {
    assert.ok(
      contract.expectedStatuses.every((status) => method.includes(String(status))),
      `${contract.method} declares expected status ${contract.expectedStatuses.join(", ")}`
    );
  }
  const scriptName = `test:migrations-${contract.scriptSlug}`;
  assert.ok(packageJson.scripts[scriptName], `package.json registers ${scriptName}`);
}

for (const documented of workerOnlyRoutes.keys()) {
  const [, path] = documented.split(" ");
  const disallowedPath = path
    .replace("/{connection_id}", "")
    .replaceAll("{notification_id}", "${notificationId}");
  assert.ok(
    !migrationsApi.includes(disallowedPath),
    `${documented} is not exposed by the browser MigrationsApi`
  );
}

const declaredPublicMethods = publicMethodNames(migrationsApi);
assert.deepEqual(
  declaredPublicMethods.sort(),
  [...browserRouteContracts.map(({ method }) => method), "classifyFailure"].sort(),
  "MigrationsApi public methods match the browser-facing documented route set plus classifyFailure"
);

assert.match(
  migrationsApi,
  /const MIGRATIONS_BASE = "\/migrations";/,
  "MIGRATIONS_BASE is declared as /migrations"
);
assert.match(
  index,
  /import \{ MigrationsApi \} from "\.\/engine\/migrations";/,
  "index.ts imports MigrationsApi"
);
assert.match(
  index,
  /migrations: MigrationsApi;/,
  "index.ts declares migrations: MigrationsApi on the engine surface"
);
assert.match(
  index,
  /migrations: new MigrationsApi\(client\)/,
  "index.ts instantiates MigrationsApi with the shared client"
);
assert.match(index, /\n\s+MigrationsApi,/, "index.ts re-exports MigrationsApi");

const importBlock = matchBlock(migrationsApi, /^import type \{\n {2}ApiFailure,/m);
const importedTypeNames = [...importBlock.matchAll(/^\s{2}([A-Za-z][A-Za-z0-9]*),?$/gm)].map(
  ([, name]) => name
);
for (const typeName of importedTypeNames) {
  assert.ok(
    new RegExp(`export (?:interface|type) ${typeName}\\b`).test(types),
    `${typeName} imported by migrations.ts is declared in types.ts`
  );
}

assert.ok(
  packageJson.scripts["test:migrations-domain"],
  "package.json registers test:migrations-domain"
);
assert.ok(
  packageJson.scripts["test:migrations"].includes("npm run test:migrations-domain"),
  "test:migrations runs test:migrations-domain"
);

function route(documented, method, scriptSlug, responseType, verb, pathFragment, options = {}) {
  return { documented, method, scriptSlug, responseType, verb, pathFragment, ...options };
}

function parseDocumentedRoutes(source) {
  return [...source.matchAll(/^##\s+(GET|POST|PUT|PATCH|DELETE)\s+([^\n]+)/gm)].map(
    ([, verb, path]) => `${verb} ${path.trim()}`
  );
}

function publicMethodNames(source) {
  const classBodyEnd = source.indexOf("\n}\n\nfunction query(");
  assert.notEqual(classBodyEnd, -1, "found the class-closing marker before helper functions");
  const classBody = source.slice(0, classBodyEnd);
  const publicClassBody = classBody.replace(/\n {2}private [\s\S]*?\n {2}\}\n/g, "\n");
  return [
    ...new Set(
      [...publicClassBody.matchAll(/\n {2}([a-zA-Z][a-zA-Z0-9]*)\([^)]*\)[^{;]*\{/g)]
        .map(([, name]) => name)
        .filter((name) => name !== "constructor")
    ),
  ];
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

function usesVerb(method, verb) {
  if (verb === "GET")
    return (
      /this\.(?:getObject|getPaginatedList)</.test(method) ||
      !/method:\s*"(POST|PATCH|PUT|DELETE)"/.test(method)
    );
  const helperByVerb = {
    POST: "postObject|getPostPath",
    PATCH: "patchObject",
    PUT: "putObject",
    DELETE: null,
  };
  if (helperByVerb[verb] && new RegExp(`this\\.(?:${helperByVerb[verb]})<`).test(method))
    return true;
  return new RegExp(`method:\\s*"${verb}"`).test(method);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
