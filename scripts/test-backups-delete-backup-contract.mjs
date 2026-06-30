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

// DELETE /{connection_id}/{backup_id} - Delete backup
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}/${backupId}", "deleteBackup uses DELETE /{connection_id}/{backup_id}");
assertIncludes(backupsApi, 'method: "DELETE"', "deleteBackup uses DELETE method");
assertIncludes(backupsApi, "BackupsDeleteBackupResponse", "deleteBackup returns BackupsDeleteBackupResponse");
assertIncludes(backupsApi, "expectedStatuses: [204]", "deleteBackup expects 204");

assertIncludes(docs, "## DELETE /{connection_id}/{backup_id}", "docs document delete endpoint");
assertIncludes(docs, "Delete", "docs describe delete operation");
assertIncludes(docs, "204 No Content", "docs show 204 response");

assertIncludes(types, "type BackupsDeleteBackupResponse = void", "types define BackupsDeleteBackupResponse as void");

console.log("Test name contract is aligned.");