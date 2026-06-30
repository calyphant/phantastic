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

// POST /{connection_id}/{backup_id}/restore - Restore backup
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}/${backupId}/restore", "restoreBackup uses POST /{connection_id}/{backup_id}/restore");
assertIncludes(backupsApi, 'method: "POST"', "restoreBackup uses POST method");
assertIncludes(backupsApi, "BackupsRestoreBackupRequest", "restoreBackup accepts BackupsRestoreBackupRequest");
assertIncludes(backupsApi, "BackupsRestoreJobStatusResponse", "restoreBackup returns BackupsRestoreJobStatusResponse");
assertIncludes(backupsApi, "expectedStatuses: [202]", "restoreBackup expects 202");

assertIncludes(docs, "## POST /{connection_id}/{backup_id}/restore", "docs document restore endpoint");
assertIncludes(docs, "Restore", "docs describe restore operation");
assertIncludes(docs, "202", "docs show 202 response");
assertIncludes(docs, "strategy", "docs include strategy field");
assertIncludes(docs, "restore_session_id", "docs include restore_session_id field");

assertIncludes(types, "type BackupsRestoreStrategy", "types define BackupsRestoreStrategy");
assertIncludes(types, '"skip" | "overwrite" | "review"', "BackupsRestoreStrategy has skip/overwrite/review");
assertIncludes(types, "interface BackupsRestoreBackupRequest", "types define BackupsRestoreBackupRequest");
assertIncludes(types, "strategy?: BackupsRestoreStrategy", "BackupsRestoreBackupRequest has strategy");
assertIncludes(types, "interface BackupsRestoreJobStatusResponse", "types define BackupsRestoreJobStatusResponse");

console.log("Test name contract is aligned.");