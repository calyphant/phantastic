import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#simulateRewind: the admin dry-run
// preview (200, read-only, no state transition) — no request body, session id
// in the path only.

const method = matchMethodBlock(backupsApi, /\n  simulateRewind\(/);

assert.match(
  method,
  /this\.client\.request<BackupsSimulateRewindResponse>\(/,
  "simulateRewind delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/restore-sessions\/\$\{restoreSessionId\}\/simulate-rewind`/,
  "simulateRewind uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "simulateRewind issues POST");
assert.match(
  method,
  /expectedStatuses:\s*\[200\]/,
  "simulateRewind treats 200 as the only success status"
);
assert.match(method, /token: accessToken/, "simulateRewind forwards the caller's access token");
assert.match(
  method,
  /auth: accessToken === undefined/,
  "simulateRewind defers to the ambient token when none is passed explicitly"
);

assert.ok(
  packageJson.scripts["test:backups-simulate-rewind"],
  "package.json registers test:backups-simulate-rewind"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-simulate-rewind"),
  "test:backups runs test:backups-simulate-rewind"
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
