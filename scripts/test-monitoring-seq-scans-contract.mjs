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
assertIncludes(docs, "## GET /{connection_id}/seq-scans", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "data[].seq_scan_ratio_pct", "docs data key");

// Types: MonitoringSeqScanMetric
assertIncludes(types, "export interface MonitoringSeqScanMetric", "types MonitoringSeqScanMetric");
assertIncludes(types, "schemaname: string", "types schemaname");
assertIncludes(types, "tablename: string", "types tablename");
assertIncludes(types, "seq_scan: number", "types seq_scan");
assertIncludes(types, "seq_scan_ratio_pct: number", "types seq_scan_ratio_pct");

// MonitoringApi: listSeqScans method
assertIncludes(monitoringApi, "listSeqScans(", "monitoringApi listSeqScans");
assertIncludes(monitoringApi, "/seq-scans", "monitoringApi /seq-scans path");

console.log("Monitoring seq-scans contract is aligned.");