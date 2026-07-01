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

// POST /{connection_id} - Create backup
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}", "createBackup uses POST /{connection_id}");
assertIncludes(backupsApi, 'method: "POST"', "createBackup uses POST method");
assertIncludes(backupsApi, "BackupsCreateBackupRequest", "createBackup accepts BackupsCreateBackupRequest");
assertIncludes(backupsApi, "BackupsCreateBackupResponse", "createBackup returns BackupsCreateBackupResponse");
assertIncludes(backupsApi, "expectedStatuses: [202]", "createBackup expects 202");

assertIncludes(docs, "## POST /{connection_id}", "docs document POST /{connection_id}");
assertIncludes(docs, "Create a new backup", "docs describe create operation");
assertIncludes(docs, "202 Accepted", "docs show 202 response");
assertIncludes(docs, "label", "docs include label field");
assertIncludes(docs, "format", "docs include format field");
assertIncludes(docs, "schema_only", "docs include schema_only field");

assertIncludes(types, "interface BackupsCreateBackupRequest", "types define BackupsCreateBackupRequest");
assertIncludes(types, "label: string", "BackupsCreateBackupRequest has label");
assertIncludes(types, "format?: BackupsFormat", "BackupsCreateBackupRequest has optional format");
assertIncludes(types, "interface BackupsCreateBackupResponse", "types define BackupsCreateBackupResponse");
assertIncludes(types, "id: string", "BackupsCreateBackupResponse has id");
assertIncludes(types, 'status: "pending"', "BackupsCreateBackupResponse has pending status");

console.log("Test name contract is aligned.");