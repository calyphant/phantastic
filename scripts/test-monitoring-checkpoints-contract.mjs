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
assertIncludes(docs, "## GET /{connection_id}/checkpoints", "docs route heading");
assertIncludes(docs, "20/minute", "docs rate limit");
assertIncludes(docs, "data.requested_checkpoint_pct", "docs data key");

// Types: MonitoringCheckpointsMetric
assertIncludes(types, "export interface MonitoringCheckpointsMetric", "types MonitoringCheckpointsMetric");
assertIncludes(types, "checkpoints_timed: number", "types checkpoints_timed");
assertIncludes(types, "checkpoints_req: number", "types checkpoints_req");
assertIncludes(types, "requested_checkpoint_pct: number", "types requested_checkpoint_pct");

// MonitoringApi: getCheckpoints method
assertIncludes(monitoringApi, "getCheckpoints(", "monitoringApi getCheckpoints");
assertIncludes(monitoringApi, "/checkpoints", "monitoringApi /checkpoints path");

console.log("Monitoring checkpoints contract is aligned.");