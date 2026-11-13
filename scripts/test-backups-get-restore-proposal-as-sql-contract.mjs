import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#getRestoreProposalAsSql: the same
// restore-proposal route with ?format=sql returns text/plain (every
// operation's preview_sql), not the JSON body — so it must bypass
// client.request() and hand the caller the raw Response to read as text.

const method = matchMethodBlock(backupsApi, /\n  getRestoreProposalAsSql\(/);

assert.match(
  method,
  /Promise<Response>/,
  "getRestoreProposalAsSql hands the caller the raw Response"
);
assert.match(
  method,
  /this\.client\.url\(/,
  "getRestoreProposalAsSql builds its URL from the shared client base"
);
assert.match(
  method,
  /restore-proposal\?format=sql/,
  "getRestoreProposalAsSql requests the sql text rendering"
);
assert.match(
  method,
  /method:\s*"POST"/,
  "getRestoreProposalAsSql issues POST (read-only preflight, not a GET)"
);
assert.match(method, /Authorization/, "getRestoreProposalAsSql wires auth headers");

assert.ok(
  packageJson.scripts["test:backups-get-restore-proposal-as-sql"],
  "package.json registers test:backups-get-restore-proposal-as-sql"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-get-restore-proposal-as-sql"),
  "test:backups runs test:backups-get-restore-proposal-as-sql"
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
