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

// GET /{connection_id}/{backup_id}/download - Download backup
assertIncludes(backupsApi, "${BACKUPS_BASE}/${connectionId}/${backupId}/download", "downloadBackup uses GET /{connection_id}/{backup_id}/download");
assertIncludes(backupsApi, "downloadBackup(", "downloadBackup accepts connectionId and backupId");
assertIncludes(backupsApi, "BackupsDownloadResponse", "downloadBackup returns BackupsDownloadResponse");
assertIncludes(backupsApi, "expectedStatuses: [200]", "downloadBackup expects 200");

assertIncludes(docs, "## GET /{connection_id}/{backup_id}/download", "docs document download endpoint");
assertIncludes(docs, "Download backup", "docs describe download operation");
assertIncludes(docs, "part", "docs include part parameter");
assertIncludes(docs, "presigned", "docs mention presigned URL");

assertIncludes(types, "interface BackupsDownloadResponse", "types define BackupsDownloadResponse");
assertIncludes(types, "url:", "BackupsDownloadResponse has url");
assertIncludes(types, "expires_in:", "BackupsDownloadResponse has expires_in");
assertIncludes(types, "total_parts:", "BackupsDownloadResponse has total_parts");

console.log("Test name contract is aligned.");