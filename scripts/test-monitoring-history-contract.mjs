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
assertIncludes(docs, "## GET /{connection_id}/history", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");

// Docs: Request params
assertIncludes(docs, "hours", "docs hours param");
assertIncludes(docs, "24", "docs default hours");

// Docs: Response
assertIncludes(docs, '"connection_id"', "docs connection_id");
assertIncludes(docs, '"snapshots"', "docs snapshots");
assertIncludes(docs, '"trend"', "docs trend");
assertIncludes(docs, "Line / sparkline chart", "docs visualization");

// Types: MonitoringHistory
assertIncludes(types, "export interface MonitoringHistory", "types MonitoringHistory");
assertIncludes(types, "connection_id: string", "types connection_id");
assertIncludes(types, "snapshots: MonitoringSnapshot[]", "types snapshots");
assertIncludes(types, "trend: MonitoringTrendPoint[]", "types trend");
assertIncludes(types, "hours: number", "types hours");
assertIncludes(types, "count: number", "types count");
assertIncludes(types, "truncated: boolean", "types truncated");

// Types: MonitoringSnapshot
assertIncludes(types, "export interface MonitoringSnapshot", "types MonitoringSnapshot");
assertIncludes(types, "id: string", "types snapshot id");
assertIncludes(types, "overall_status:", "types snapshot status");
assertIncludes(types, "score: number", "types snapshot score");
assertIncludes(types, "collected_at: string", "types collected_at");

// Types: MonitoringTrendPoint
assertIncludes(types, "export interface MonitoringTrendPoint", "types MonitoringTrendPoint");
assertIncludes(types, "t: string", "types trend t");
assertIncludes(types, "score: number", "types trend score");
assertIncludes(types, "status:", "types trend status");

// Types: MonitoringHistoryParams
assertIncludes(types, "export interface MonitoringHistoryParams", "types MonitoringHistoryParams");
assertIncludes(types, "hours?: number", "types hours param");

// MonitoringApi: getHistory method
assertIncludes(monitoringApi, "getHistory(", "monitoringApi getHistory");
assertIncludes(monitoringApi, "/history", "monitoringApi /history path");

console.log("Monitoring history contract is aligned.");