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

// POST /{connection_id}/diff - Diff backups
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}/diff", "diffBackups uses POST /{connection_id}/diff");
assertIncludes(backupsApi, 'method: "POST"', "diffBackups uses POST method");
assertIncludes(backupsApi, "BackupsDiffBackupsRequest", "diffBackups accepts BackupsDiffBackupsRequest");
assertIncludes(backupsApi, "BackupsDiffBackupsResponse", "diffBackups returns BackupsDiffBackupsResponse");
assertIncludes(backupsApi, "expectedStatuses: [200]", "diffBackups expects 200");

assertIncludes(docs, "## POST /{connection_id}/diff", "docs document diff endpoint");
assertIncludes(docs, "Compare", "docs describe compare operation");
assertIncludes(docs, "backup_a_id", "docs include backup_a_id");
assertIncludes(docs, "backup_b_id", "docs include backup_b_id");
assertIncludes(docs, "has_destructive_changes", "docs include destructive changes flag");

assertIncludes(types, "interface BackupsDiffBackupsRequest", "types define BackupsDiffBackupsRequest");
assertIncludes(types, "backup_a_id:", "BackupsDiffBackupsRequest has backup_a_id");
assertIncludes(types, "backup_b_id:", "BackupsDiffBackupsRequest has backup_b_id");
assertIncludes(types, "interface BackupsDiffBackupsResponse", "types define BackupsDiffBackupsResponse");
assertIncludes(types, "changes: BackupsSchemaChange[]", "BackupsDiffBackupsResponse has changes");

console.log("Test name contract is aligned.");