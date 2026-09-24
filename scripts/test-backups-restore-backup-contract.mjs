import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#restoreBackup: verifies the method issues the
// right HTTP verb, hits the right URL template with both path params, defaults the
// body to an empty object (phase 1 dry-run trigger), and treats 202 as the only
// success status -- independent of how backups.md happens to word it.

const method = matchMethodBlock(backupsApi, /\n  restoreBackup\(/);

assert.match(
  method,
  /this\.client\.request<BackupsRestoreJobStatusResponse>\(/,
  "restoreBackup delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/\$\{backupId\}\/restore`/,
  "restoreBackup uses expected path template with both connectionId and backupId"
);
assert.match(method, /method:\s*"POST"/, "restoreBackup issues POST");
assert.match(method, /\bbody,/, "restoreBackup forwards the request body");
assert.match(
  method,
  /expectedStatuses:\s*\[202\]/,
  "restoreBackup treats 202 as the only success status (async job)"
);

const signature = matchDeclaration(backupsApi, /\n {2}restoreBackup\(/);
assert.match(
  signature,
  /body: BackupsRestoreBackupRequest = \{\}/,
  "restoreBackup defaults body to {} so a bodiless call triggers phase 1 (dry-run conflict scan)"
);

assert.ok(
  packageJson.scripts["test:backups-restore-backup"],
  "package.json registers test:backups-restore-backup"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-restore-backup"),
  "test:backups runs test:backups-restore-backup"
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
