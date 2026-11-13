import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#getRestoreProposal: read-only preflight
// (viewer, no role escalation) that must POST to the restore-proposal path and
// treat 200 as the only success status. The ?format=sql text rendering lives
// in getRestoreProposalAsSql, not here.

const method = matchMethodBlock(backupsApi, /\n  getRestoreProposal\(/);

assert.match(
  method,
  /this\.client\.request<BackupsRestoreProposalResponse>\(/,
  "getRestoreProposal delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/\$\{backupId\}\/restore-proposal`/,
  "getRestoreProposal uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "getRestoreProposal issues POST");
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "getRestoreProposal treats 200 as the only success status"
);
assert.match(method, /token: accessToken/, "getRestoreProposal forwards the caller's access token");
assert.match(
  method,
  /auth: accessToken === undefined/,
  "getRestoreProposal defers to the ambient token when none is passed explicitly"
);

assert.ok(
  packageJson.scripts["test:backups-get-restore-proposal"],
  "package.json registers test:backups-get-restore-proposal"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-get-restore-proposal"),
  "test:backups runs test:backups-get-restore-proposal"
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
