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
assertIncludes(docs, "## GET /{connection_id}/temp-files", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "data.temp_bytes", "docs data key");

// Types: MonitoringTempFilesMetric
assertIncludes(types, "export interface MonitoringTempFilesMetric", "types MonitoringTempFilesMetric");
assertIncludes(types, "temp_files: number", "types temp_files");
assertIncludes(types, "temp_size: string", "types temp_size");
assertIncludes(types, "temp_bytes: number", "types temp_bytes");
assertIncludes(types, "deadlocks: number", "types deadlocks");

// MonitoringApi: getTempFiles method
assertIncludes(monitoringApi, "getTempFiles(", "monitoringApi getTempFiles");
assertIncludes(monitoringApi, "/temp-files", "monitoringApi /temp-files path");

console.log("Monitoring temp-files contract is aligned.");