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
assertIncludes(docs, "## GET /{connection_id}/replication", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "Gauge card per replica", "docs visualization");
assertIncludes(docs, "data[].replay_lag_seconds", "docs data key");

// Docs: Response fields
assertIncludes(docs, '"client_addr"', "docs client_addr");
assertIncludes(docs, '"application_name"', "docs application_name");
assertIncludes(docs, '"state"', "docs state");
assertIncludes(docs, '"replay_lag_seconds"', "docs replay_lag_seconds");

// Types: MonitoringReplicationMetric
assertIncludes(types, "export interface MonitoringReplicationMetric", "types MonitoringReplicationMetric");
assertIncludes(types, "client_addr: string", "types client_addr");
assertIncludes(types, "application_name: string", "types application_name");
assertIncludes(types, "state: string", "types state");
assertIncludes(types, "replay_lag_seconds: number", "types replay_lag_seconds");
assertIncludes(types, "write_lag_seconds: number", "types write_lag_seconds");
assertIncludes(types, "flush_lag_seconds: number", "types flush_lag_seconds");

// MonitoringApi: listReplication method
assertIncludes(monitoringApi, "listReplication(", "monitoringApi listReplication");
assertIncludes(monitoringApi, "/replication", "monitoringApi /replication path");

console.log("Monitoring replication contract is aligned.");