import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#getRestoreJobStatus: verifies the method issues
// the right HTTP verb, hits the workspace-agnostic /restore/{job_id}/status path
// (not nested under a connection), and treats 200 as the only success status --
// independent of how backups.md happens to word it.

const method = matchMethodBlock(backupsApi, /\n  getRestoreJobStatus\(/);

assert.match(
  method,
  /this\.client\.request<BackupsRestoreJobStatusResponse>\(/,
  "getRestoreJobStatus delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/restore\/\$\{jobId\}\/status`/,
  "getRestoreJobStatus uses expected path template (not nested under a connection id)"
);
assert.doesNotMatch(
  method,
  /method:\s*"(POST|PUT|PATCH|DELETE)"/,
  "getRestoreJobStatus does not override the default GET verb"
);
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "getRestoreJobStatus treats 200 as the only success status"
);
assert.doesNotMatch(
  method,
  /,\s*body\s*[,}]/,
  "getRestoreJobStatus does not send a body it has no business sending"
);

const signature = matchDeclaration(backupsApi, /\n {2}getRestoreJobStatus\(/);
assert.match(
  signature,
  /jobId: string/,
  "getRestoreJobStatus takes jobId, not a connectionId + backupId pair"
);
assert.doesNotMatch(
  signature,
  /connectionId/,
  "getRestoreJobStatus is workspace/connection agnostic on the wire (job id alone identifies the job)"
);

assert.ok(
  packageJson.scripts["test:backups-get-restore-job-status"],
  "package.json registers test:backups-get-restore-job-status"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-get-restore-job-status"),
  "test:backups runs test:backups-get-restore-job-status"
);

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  return source.slice(start, closeParenIndex + 1);
}

function findMatchingParen(source, openParenIndex) {
  let depth = 0;
  for (let index = openParenIndex; index < source.length; index += 1) {
    const char = source[index];
    if (char === "(" || char === "{" || char === "[") depth += 1;
    if (char === ")" || char === "}" || char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  assert.fail("Unbalanced parens");
}

function readBalancedBlock(source, start, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Missing closing brace");
}
