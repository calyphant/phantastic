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
assertIncludes(docs, "## GET /{connection_id}/locks", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "data[].granted", "docs data key");

// Docs: Response fields
assertIncludes(docs, '"pid"', "docs pid");
assertIncludes(docs, '"mode"', "docs mode");
assertIncludes(docs, '"granted"', "docs granted");
assertIncludes(docs, '"duration"', "docs duration");

// Types: MonitoringLockMetric
assertIncludes(types, "export interface MonitoringLockMetric", "types MonitoringLockMetric");
assertIncludes(types, "pid: number", "types pid");
assertIncludes(types, "mode: string", "types mode");
assertIncludes(types, "granted: boolean", "types granted");
assertIncludes(types, "locktype: string", "types locktype");
assertIncludes(types, "table_name: string", "types table_name");
assertIncludes(types, "query: string", "types query");
assertIncludes(types, "state: string", "types state");
assertIncludes(types, "duration: string", "types duration");

// MonitoringApi: listLocks method
assertIncludes(monitoringApi, "listLocks(", "monitoringApi listLocks");
assertIncludes(monitoringApi, "/locks", "monitoringApi /locks path");

console.log("Monitoring locks contract is aligned.");