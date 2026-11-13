import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#acknowledgeRestoreSnapshot: the loud-UX
// checkpoint (sha256 + size_bytes + downloaded_at, 200 + session) that unblocks
// start() — the proof-of-download body is required, never defaulted.

const method = matchMethodBlock(backupsApi, /\n  acknowledgeRestoreSnapshot\(/);

assert.match(
  method,
  /this\.client\.request<BackupsRestoreSessionResponse>\(/,
  "acknowledgeRestoreSnapshot delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/restore-sessions\/\$\{restoreSessionId\}\/snapshot-ack`/,
  "acknowledgeRestoreSnapshot uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "acknowledgeRestoreSnapshot issues POST");
assert.match(method, /\bbody,/, "acknowledgeRestoreSnapshot forwards the request body");
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "acknowledgeRestoreSnapshot treats 200 as the only success status"
);
assert.match(
  method,
  /token: accessToken/,
  "acknowledgeRestoreSnapshot forwards the caller's access token"
);
assert.match(
  method,
  /auth: accessToken === undefined/,
  "acknowledgeRestoreSnapshot defers to the ambient token when none is passed explicitly"
);

const signature = matchDeclaration(backupsApi, /\n {2}acknowledgeRestoreSnapshot\(/);
assert.match(
  signature,
  /body: BackupsAcknowledgeRestoreSnapshotRequest/,
  "acknowledgeRestoreSnapshot requires a body param (no default)"
);

assert.ok(
  packageJson.scripts["test:backups-acknowledge-restore-snapshot"],
  "package.json registers test:backups-acknowledge-restore-snapshot"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-acknowledge-restore-snapshot"),
  "test:backups runs test:backups-acknowledge-restore-snapshot"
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
