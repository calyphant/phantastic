import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#startRestoreSession: kicks off the
// executor (202 + job_id) with conflict_strategy + table/reconciliation
// choices — the body is required, never defaulted.

const method = matchMethodBlock(backupsApi, /\n  startRestoreSession\(/);

assert.match(
  method,
  /this\.client\.request<BackupsRestoreSessionJobResponse>\(/,
  "startRestoreSession delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/restore-sessions\/\$\{restoreSessionId\}\/start`/,
  "startRestoreSession uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "startRestoreSession issues POST");
assert.match(method, /\bbody,/, "startRestoreSession forwards the request body");
assert.match(
  method,
  /expectedStatuses:\s*\[202\]/,
  "startRestoreSession treats 202 as the only success status (async job)"
);
assert.match(
  method,
  /token: accessToken/,
  "startRestoreSession forwards the caller's access token"
);
assert.match(
  method,
  /auth: accessToken === undefined/,
  "startRestoreSession defers to the ambient token when none is passed explicitly"
);

const signature = matchDeclaration(backupsApi, /\n {2}startRestoreSession\(/);
assert.match(
  signature,
  /body: BackupsStartRestoreSessionRequest/,
  "startRestoreSession requires a body param (no default)"
);

assert.ok(
  packageJson.scripts["test:backups-start-restore-session"],
  "package.json registers test:backups-start-restore-session"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-start-restore-session"),
  "test:backups runs test:backups-start-restore-session"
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
