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

// GET /{connection_id}/schedule - Get schedule
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}/schedule", "getSchedule uses GET /{connection_id}/schedule");
assertIncludes(backupsApi, "getSchedule(", "getSchedule accepts connectionId");
assertIncludes(backupsApi, "BackupsScheduleResponse", "getSchedule returns BackupsScheduleResponse");
assertIncludes(backupsApi, "expectedStatuses: [200]", "getSchedule expects 200");

assertIncludes(docs, "## GET /{connection_id}/schedule", "docs document get schedule endpoint");
assertIncludes(docs, "Read the backup schedule", "docs describe read operation");
assertIncludes(docs, "last_run", "docs include last_run field");

assertIncludes(types, "interface BackupsScheduleResponse", "types define BackupsScheduleResponse");
assertIncludes(types, "cron: string", "BackupsScheduleResponse has cron");
assertIncludes(types, "label_template:", "BackupsScheduleResponse has label_template");
assertIncludes(types, "format: BackupsFormat", "BackupsScheduleResponse has format");
assertIncludes(types, "next_run:", "BackupsScheduleResponse has next_run");
assertIncludes(types, "last_run:", "BackupsScheduleResponse has last_run");

console.log("Test name contract is aligned.");