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

// DELETE /{connection_id}/schedule - Delete schedule
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}/schedule", "deleteSchedule uses DELETE /{connection_id}/schedule");
assertIncludes(backupsApi, 'method: "DELETE"', "deleteSchedule uses DELETE method");
assertIncludes(backupsApi, "BackupsDeleteScheduleResponse", "deleteSchedule returns BackupsDeleteScheduleResponse");
assertIncludes(backupsApi, "expectedStatuses: [204]", "deleteSchedule expects 204");

assertIncludes(docs, "## DELETE /{connection_id}/schedule", "docs document delete schedule endpoint");
assertIncludes(docs, "Delete the backup schedule", "docs describe delete operation");
assertIncludes(docs, "204 No Content", "docs show 204 response");

assertIncludes(types, "type BackupsDeleteScheduleResponse = void", "types define BackupsDeleteScheduleResponse as void");

console.log("Test name contract is aligned.");