import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const backupsApi = readFileSync("src/lib/api/engine/backups.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for BackupsApi#deleteSchedule: verifies the method issues the
// right HTTP verb, hits the right URL template, sends no body, and treats 204 as
// the only success status -- independent of how backups.md happens to word it.

const method = matchMethodBlock(backupsApi, /\n  deleteSchedule\(/);

assert.match(
  method,
  /this\.client\.request<BackupsDeleteScheduleResponse>\(/,
  "deleteSchedule delegates to client.request()"
);
assert.match(
  method,
  /`\$\{BACKUPS_BASE\}\/\$\{connectionId\}\/schedule`/,
  "deleteSchedule uses expected path template"
);
assert.match(method, /method:\s*"DELETE"/, "deleteSchedule issues DELETE");
assert.doesNotMatch(
  method,
  /,\s*body\s*[,}]/,
  "deleteSchedule does not send a body it has no business sending"
);
assert.match(
  method,
  /expectedStatuses:\s*\[204\]/,
  "deleteSchedule treats 204 as the only success status"
);

assert.ok(
  packageJson.scripts["test:backups-delete-schedule"],
  "package.json registers test:backups-delete-schedule"
);
assert.ok(
  packageJson.scripts["test:backups"],
  "package.json includes aggregate test:backups script"
);
assert.ok(
  packageJson.scripts["test:backups"].includes("npm run test:backups-delete-schedule"),
  "test:backups runs test:backups-delete-schedule"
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
