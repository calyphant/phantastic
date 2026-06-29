import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const monitoringDoc = readFileSync("src/docs/api/monitoring.md", "utf8");
const monitoringApi = readFileSync("src/lib/api/platform/monitoring.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");

const routeContracts = [
  ["GET /{connection_id}/overview", "getOverview"],
  ["GET /{connection_id}/tables", "listTables"],
  ["GET /{connection_id}/indexes", "listIndexes"],
  ["GET /{connection_id}/queries", "listQueries"],
  ["GET /{connection_id}/locks", "listLocks"],
  ["GET /{connection_id}/connections", "getConnections"],
  ["GET /{connection_id}/cache", "getCache"],
  ["GET /{connection_id}/bloat", "listBloat"],
  ["GET /{connection_id}/replication", "listReplication"],
  ["GET /{connection_id}/xid", "getXid"],
  ["GET /{connection_id}/vacuum", "listVacuum"],
  ["GET /{connection_id}/transactions", "listTransactions"],
  ["GET /{connection_id}/seq-scans", "listSeqScans"],
  ["GET /{connection_id}/checkpoints", "getCheckpoints"],
  ["GET /{connection_id}/temp-files", "getTempFiles"],
  ["GET /{connection_id}/health-report", "getHealthReport"],
  ["GET /{connection_id}/history", "getHistory"],
  ["POST /{connection_id}/recommendations", "createRecommendations"],
  ["POST /{connection_id}/recommendations/apply", "applyRecommendation"],
];

const documentedRoutes = [...monitoringDoc.matchAll(/^##\s+([A-Z]+\s+[^`\n]+)/gm)].map(([, route]) =>
  route.trim()
);
assert.deepEqual(documentedRoutes, routeContracts.map(([route]) => route));

for (const [route, method] of routeContracts) {
  assert.match(monitoringDoc, new RegExp(`^## ${escapeRegExp(route)}`, "m"));
  assert.match(monitoringApi, new RegExp(`\n  ${method}\\(`));
}

for (const requiredType of [
  "MonitoringRestrictedEnvelope",
  "MonitoringOverview",
  "MonitoringTableMetric",
  "MonitoringIndexMetric",
  "MonitoringQueryMetric",
  "MonitoringLockMetric",
  "MonitoringConnectionsMetric",
  "MonitoringCacheMetric",
  "MonitoringBloatMetric",
  "MonitoringReplicationMetric",
  "MonitoringXidMetric",
  "MonitoringVacuumMetric",
  "MonitoringTransactionMetric",
  "MonitoringSeqScanMetric",
  "MonitoringCheckpointsMetric",
  "MonitoringTempFilesMetric",
  "MonitoringHealthReport",
  "MonitoringHistory",
  "MonitoringRecommendationsResponse",
  "MonitoringApplyRecommendationRequest",
  "MonitoringApplyRecommendationResponse",
  "MonitoringErrorCode",
]) {
  assert.match(types, new RegExp(`(interface|type) ${requiredType}\\b`));
}

for (const errorCode of [
  "HTTP_ERROR",
  "INSUFFICIENT_PRIVILEGES",
  "APPLY_LOCK_CONTENTION",
  "RATE_LIMITED",
  "VALIDATION_ERROR",
]) {
  assert.match(types, new RegExp(`"${errorCode}"`));
}

assert.match(monitoringApi, /encodeURIComponent\(connectionId\)/);
assert.match(monitoringApi, /auth: token === undefined/);
assert.match(monitoringApi, /expectedStatuses: \[200\]/);
assert.match(index, /monitoring: MonitoringApi;/);
assert.match(index, /monitoring: new MonitoringApi\(client\)/);

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
