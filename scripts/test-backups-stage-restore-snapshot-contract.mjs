import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#stageRestoreSnapshot: stages the
// pre-restore/pre-rewind snapshot synchronously (200 + session, not a job
// envelope) — mandatory for rewind_then_restore before start().

const method = matchMethodBlock(backupsApi, /\n  stageRestoreSnapshot\(/);

assert.match(
  method,
  /this\.client\.request<BackupsRestoreSessionResponse>\(/,
  "stageRestoreSnapshot delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/restore-sessions\/\$\{restoreSessionId\}\/snapshot`/,
  "stageRestoreSnapshot uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "stageRestoreSnapshot issues POST");
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "stageRestoreSnapshot treats 200 as the only success status (synchronous, not a job)"
);
assert.match(
  method,
  /token: accessToken/,
  "stageRestoreSnapshot forwards the caller's access token"
);
assert.match(
  method,
  /auth: accessToken === undefined/,
  "stageRestoreSnapshot defers to the ambient token when none is passed explicitly"
);

assert.ok(
  packageJson.scripts["test:backups-stage-restore-snapshot"],
  "package.json registers test:backups-stage-restore-snapshot"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-stage-restore-snapshot"),
  "test:backups runs test:backups-stage-restore-snapshot"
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
