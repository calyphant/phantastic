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
assertIncludes(docs, "## GET /{connection_id}/vacuum", "docs route heading");
assertIncludes(docs, "10/minute", "docs rate limit");
assertIncludes(docs, "Table with time column", "docs visualization");
assertIncludes(docs, "data[].dead_ratio_pct", "docs data key");

// Types: MonitoringVacuumMetric
assertIncludes(types, "export interface MonitoringVacuumMetric", "types MonitoringVacuumMetric");
assertIncludes(types, "schemaname: string", "types schemaname");
assertIncludes(types, "tablename: string", "types tablename");
assertIncludes(types, "dead_ratio_pct: number", "types dead_ratio_pct");
assertIncludes(types, "last_vacuum: string | null", "types last_vacuum");
assertIncludes(types, "last_autovacuum: string | null", "types last_autovacuum");
assertIncludes(types, "autovacuum_count: number", "types autovacuum_count");

// MonitoringApi: listVacuum method
assertIncludes(monitoringApi, "listVacuum(", "monitoringApi listVacuum");
assertIncludes(monitoringApi, "/vacuum", "monitoringApi /vacuum path");

console.log("Monitoring vacuum contract is aligned.");