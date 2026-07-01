import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/monitoring.md");
const monitoringApi = read("src/lib/api/platform/monitoring.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include ${needle}`);
}

// Docs: Route exists
assertIncludes(docs, "## GET /{connection_id}/connections", "docs route heading");
assertIncludes(docs, "30/minute", "docs rate limit");
assertIncludes(docs, "Stacked bar or donut", "docs visualization");
assertIncludes(docs, "data.{active,idle,idle_in_transaction,waiting_on_lock}", "docs data keys");

// Docs: Response fields
assertIncludes(docs, '"active"', "docs active");
assertIncludes(docs, '"idle"', "docs idle");
assertIncludes(docs, '"idle_in_transaction"', "docs idle_in_transaction");
assertIncludes(docs, '"waiting_on_lock"', "docs waiting_on_lock");
assertIncludes(docs, '"max_connections"', "docs max_connections");

// Types: MonitoringConnectionsMetric
assertIncludes(types, "export interface MonitoringConnectionsMetric", "types MonitoringConnectionsMetric");
assertIncludes(types, "active: number", "types active");
assertIncludes(types, "idle: number", "types idle");
assertIncludes(types, "idle_in_transaction: number", "types idle_in_transaction");
assertIncludes(types, "waiting_on_lock: number", "types waiting_on_lock");
assertIncludes(types, "total: number", "types total");
assertIncludes(types, "max_connections: number", "types max_connections");

// MonitoringApi: getConnections method
assertIncludes(monitoringApi, "getConnections(", "monitoringApi getConnections");
assertIncludes(monitoringApi, "/connections", "monitoringApi /connections path");

console.log("Monitoring connections contract is aligned.");