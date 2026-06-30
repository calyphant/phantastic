import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");
const docs = read("src/docs/api/backups.md");
const backupsApi = read("src/lib/api/engine/backups.ts");
const types = read("src/lib/api/types.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include "${needle}"`);
}

const BACKUPS_BASE = "/backups";

// GET /restore/{job_id}/status - Get restore job status
assertIncludes(backupsApi, "${BACKUPS_BASE}/restore/${jobId}/status", "getRestoreJobStatus uses GET /restore/{job_id}/status");
assertIncludes(backupsApi, "getRestoreJobStatus(", "getRestoreJobStatus accepts jobId parameter");
assertIncludes(backupsApi, "BackupsRestoreJobStatusResponse", "getRestoreJobStatus returns BackupsRestoreJobStatusResponse");
assertIncludes(backupsApi, "expectedStatuses: [200]", "getRestoreJobStatus expects 200");

assertIncludes(docs, "## GET /restore/{job_id}/status", "docs document restore status endpoint");
assertIncludes(docs, "Poll restore job", "docs describe polling operation");

assertIncludes(types, "type BackupsRestoreJobStatus", "types define BackupsRestoreJobStatus");
assertIncludes(types, '"PENDING" | "PROCESSING" | "COMPLETED" | "FAILED"', "BackupsRestoreJobStatus has expected states");
assertIncludes(types, "interface BackupsRestoreJobStatusResponse", "types define BackupsRestoreJobStatusResponse");
assertIncludes(types, "status: BackupsRestoreJobStatus", "BackupsRestoreJobStatusResponse has status");
assertIncludes(types, "result: BackupsRestoreJobResult", "BackupsRestoreJobStatusResponse has result");

console.log("Test name contract is aligned.");