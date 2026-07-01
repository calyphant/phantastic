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
assertIncludes(docs, "## GET /{connection_id}/xid", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "Gauge card", "docs visualization");
assertIncludes(docs, "data.xid_percent_used", "docs data key");
assertIncludes(docs, "Red zone above 75%", "docs threshold");

// Docs: Response fields
assertIncludes(docs, '"xid_age"', "docs xid_age");
assertIncludes(docs, '"xid_percent_used"', "docs xid_percent_used");

// Types: MonitoringXidMetric
assertIncludes(types, "export interface MonitoringXidMetric", "types MonitoringXidMetric");
assertIncludes(types, "datname: string", "types datname");
assertIncludes(types, "xid_age: number", "types xid_age");
assertIncludes(types, "xid_percent_used: number", "types xid_percent_used");
assertIncludes(types, "xids_remaining: number", "types xids_remaining");

// MonitoringApi: getXid method
assertIncludes(monitoringApi, "getXid(", "monitoringApi getXid");
assertIncludes(monitoringApi, "/xid", "monitoringApi /xid path");

console.log("Monitoring xid contract is aligned.");