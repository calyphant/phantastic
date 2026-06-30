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

// POST /{connection_id}/schedule - Create or update schedule
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}/schedule", "createOrUpdateSchedule uses POST /{connection_id}/schedule");
assertIncludes(backupsApi, 'method: "POST"', "createOrUpdateSchedule uses POST method");
assertIncludes(backupsApi, "BackupsScheduleRequest", "createOrUpdateSchedule accepts BackupsScheduleRequest");
assertIncludes(backupsApi, "BackupsScheduleSummaryResponse", "createOrUpdateSchedule returns BackupsScheduleSummaryResponse");
assertIncludes(backupsApi, "expectedStatuses: [201]", "createOrUpdateSchedule expects 201");

assertIncludes(docs, "## POST /{connection_id}/schedule", "docs document create/update schedule endpoint");
assertIncludes(docs, "Create or update", "docs describe upsert operation");
assertIncludes(docs, "201 Created", "docs show 201 response");
assertIncludes(docs, "cron", "docs include cron field");
assertIncludes(docs, "label_template", "docs include label_template field");
assertIncludes(docs, "schedule", "docs include schedule reference");

assertIncludes(types, "interface BackupsScheduleRequest", "types define BackupsScheduleRequest");
assertIncludes(types, "cron: string", "BackupsScheduleRequest has cron");
assertIncludes(types, "label_template?: string", "BackupsScheduleRequest has optional label_template");
assertIncludes(types, "interface BackupsScheduleSummaryResponse", "types define BackupsScheduleSummaryResponse");
assertIncludes(types, "next_run:", "BackupsScheduleSummaryResponse has next_run");

console.log("Test name contract is aligned.");