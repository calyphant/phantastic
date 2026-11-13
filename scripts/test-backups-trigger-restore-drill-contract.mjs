import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#triggerRestoreDrill: queues the
// on-demand full drill in the ephemeral_compute queue (202, sql-only in v1).
// The result lands as a full_drill row in getBackupHealth — this method only
// queues, never returns the outcome.

const method = matchMethodBlock(backupsApi, /\n  triggerRestoreDrill\(/);

assert.match(
  method,
  /this\.client\.request<BackupsTriggerDrillResponse>\(/,
  "triggerRestoreDrill delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/\$\{backupId\}\/health\/drill`/,
  "triggerRestoreDrill uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "triggerRestoreDrill issues POST");
assert.match(
  method,
  /expectedStatuses:\s*\[202\]/,
  "triggerRestoreDrill treats 202 as the only success status (async drill)"
);
assert.match(
  method,
  /token: accessToken/,
  "triggerRestoreDrill forwards the caller's access token"
);
assert.match(
  method,
  /auth: accessToken === undefined/,
  "triggerRestoreDrill defers to the ambient token when none is passed explicitly"
);

assert.ok(
  packageJson.scripts["test:backups-trigger-restore-drill"],
  "package.json registers test:backups-trigger-restore-drill"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-trigger-restore-drill"),
  "test:backups runs test:backups-trigger-restore-drill"
);

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  assert.notEqual(openParenIndex, -1, `Missing method parens: ${startPattern}`);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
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
