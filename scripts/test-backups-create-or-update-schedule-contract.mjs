import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#createOrUpdateSchedule: verifies the method
// issues the right HTTP verb, hits the right URL template, forwards the request
// body, and treats 201 as the only success status (this is an upsert, so it
// always reports "created" semantics even on update) -- independent of how
// backups.md happens to word it.

const method = matchMethodBlock(backupsApi, /\n  createOrUpdateSchedule\(/);

assert.match(
  method,
  /this\.client\.request<BackupsScheduleSummaryResponse>\(/,
  "createOrUpdateSchedule delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/schedule`/,
  "createOrUpdateSchedule uses expected path template"
);
assert.match(method, /method:\s*"POST"/, "createOrUpdateSchedule issues POST");
assert.match(method, /\bbody,/, "createOrUpdateSchedule forwards the request body");
assert.match(
  method,
  /expectedStatuses:\s*\[201\]/,
  "createOrUpdateSchedule treats 201 as the only success status"
);

const signature = matchDeclaration(backupsApi, /\n {2}createOrUpdateSchedule\(/);
assert.match(
  signature,
  /body: BackupsScheduleRequest/,
  "createOrUpdateSchedule requires a body param (no default)"
);

assert.ok(
  packageJson.scripts["test:backups-create-or-update-schedule"],
  "package.json registers test:backups-create-or-update-schedule"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-create-or-update-schedule"),
  "test:backups runs test:backups-create-or-update-schedule"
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
