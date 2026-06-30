import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionsDoc = readFileSync("src/docs/api/connections.md", "utf8");
const connectionsApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const apiTypes = readFileSync("src/lib/api/types.ts", "utf8");
const apiIndex = readFileSync("src/lib/api/index.ts", "utf8");
const apiErrors = readFileSync("src/lib/api/errors.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeContracts = [
  ["POST /test", "testConnection", "ConnectionTestRequest", "ConnectionTestResponse"],
  ["POST /", "createConnection", "ConnectionCreateRequest", "ConnectionResponse"],
  ["GET /", "listConnections", "ConnectionListParams", "ConnectionListResponse"],
  ["GET /{connection_id}", "getConnection", "connectionId", "ConnectionResponse"],
  ["PATCH /{connection_id}", "updateConnection", "ConnectionUpdateRequest", "ConnectionResponse"],
  ["DELETE /{connection_id}", "deleteConnection", "connectionId", "void"],
  ["POST /{connection_id}/ping", "pingConnection", "ConnectionPingResponse", "classifyPingFailure"],
  [
    "POST /{connection_id}/heartbeat",
    "heartbeatConnection",
    "ConnectionHeartbeatResponse",
    "classifyHeartbeatFailure",
  ],
  [
    "POST /{connection_id}/refresh",
    "refreshConnection",
    "ConnectionResponse",
    "classifyRefreshFailure",
  ],
  [
    "POST /{connection_id}/baseline/retry",
    "retryBaseline",
    "ConnectionResponse",
    "classifyRetryBaselineFailure",
  ],
  [
    "POST /{connection_id}/baseline/reonboard",
    "reonboardBaseline",
    "ConnectionReonboardBaselineRequest",
    "classifyReonboardBaselineFailure",
  ],
];

const documentedRoutes = [...connectionsDoc.matchAll(/^##\s+([A-Z]+\s+[^\n]+)/gm)]
  .map(([, route]) => route)
  .filter((route) => route !== "Overview");
assert.deepEqual(
  documentedRoutes,
  routeContracts.map(([route]) => route),
  "Connections docs and route registry must stay in lockstep"
);

for (const [route, method, ...symbols] of routeContracts) {
  assert.match(
    connectionsDoc,
    new RegExp(`^## ${escapeRegExp(route)}$`, "m"),
    `doc includes ${route}`
  );
  assert.match(connectionsApi, new RegExp(`\\n  ${method}\\(`), `ConnectionApi includes ${method}`);
  for (const symbol of symbols)
    assert.match(
      connectionsApi + apiTypes,
      new RegExp(`\\b${escapeRegExp(symbol)}\\b`),
      `${symbol} is wired`
    );
}

for (const symbol of [
  "ConnectionLifecycleState",
  "ConnectionStatus",
  "ConnectionCloudProvider",
  "ConnectionCapabilities",
  "ConnectionBaselineState",
  "ConnectionResponse",
  "ConnectionFailureType",
]) {
  assert.match(
    apiTypes,
    new RegExp(`export (type|interface) ${symbol}\\b`),
    `${symbol} is exported from api types`
  );
}

for (const provider of [
  "neon",
  "supabase",
  "railway",
  "render",
  "aws_rds",
  "google_cloud_sql",
  "azure",
  "local",
  "unknown",
]) {
  assert.match(apiTypes, new RegExp(`"${provider}"`), `cloud provider ${provider} is typed`);
}

for (const status of [
  "active",
  "sleeping",
  "unreachable",
  "degraded",
  "baseline_required",
  "ready",
]) {
  assert.match(apiTypes, new RegExp(`"${status}"`), `connection state ${status} is typed`);
}

assert.match(
  apiIndex,
  /engine:\s*{\s*migrations: MigrationsApi;\s*extensions: ExtensionApi;\s*connections: ConnectionApi;\s*backups: BackupsApi;\s*}/s,
  "index exposes engine.connections"
);
assert.match(apiIndex, /connections: new ConnectionApi\(client\)/, "factory creates ConnectionApi");
assert.match(
  apiIndex,
  /export \{ ApiClient, AuthApi, AiApi, BillingApi, BackupsApi, ConnectionApi, ExtensionApi, MigrationsApi, MonitoringApi, NotificationsApi, TeamsApi, UsersApi \};/,
  "ConnectionApi is exported"
);
assert.match(apiErrors, /detailText/, "connection classifiers use normalized FastAPI detail text");
assert.equal(
  packageJson.scripts["test:connections-domain"],
  "node scripts/test-connections-domain-contract.mjs"
);
assert.ok(packageJson.scripts["test:connections"].includes("test:connections-domain"));
assert.ok(packageJson.scripts.test.includes("test:connections"));

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
