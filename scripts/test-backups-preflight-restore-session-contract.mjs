import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#preflightRestoreSession: advances
// proposed → preflighted as a background job (202 + job_id), with no request
// body — the session id in the path is the only input.

const method = matchMethodBlock(backupsApi, /\n  preflightRestoreSession\(/);

assert.match(
  method,
  /this\.client\.request<BackupsRestoreSessionJobResponse>\(/,
  "preflightRestoreSession delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/restore-sessions\/\$\{restoreSessionId\}\/preflight`/,
  "preflightRestoreSession uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "preflightRestoreSession issues POST");
assert.match(
  method,
  /expectedStatuses:\s*\[202\]/,
  "preflightRestoreSession treats 202 as the only success status (async job)"
);
assert.match(
  method,
  /token: accessToken/,
  "preflightRestoreSession forwards the caller's access token"
);
assert.match(
  method,
  /auth: accessToken === undefined/,
  "preflightRestoreSession defers to the ambient token when none is passed explicitly"
);

assert.ok(
  packageJson.scripts["test:backups-preflight-restore-session"],
  "package.json registers test:backups-preflight-restore-session"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-preflight-restore-session"),
  "test:backups runs test:backups-preflight-restore-session"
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
