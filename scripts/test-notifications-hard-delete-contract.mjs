import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const notificationsApi = readFileSync("src/lib/api/platform/notifications.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for NotificationsApi#hardDelete: verifies the method
// issues the right HTTP verb, hits the right URL template, and declares the
// non-default 204 success status explicitly -- independent of how
// notifications.md happens to word it (the doc is fragile and not the source
// of truth for this).

const method = matchMethodBlock(notificationsApi, /\n {2}hardDelete\(/);

assert.match(method, /this\.authed<NotificationHardDeleteResponse>\(/, "hardDelete delegates to authed()");
assert.match(
  method,
  /`\/\$\{encodeURIComponent\(notificationId\)\}\/hard`/,
  "hardDelete uses expected path template with notificationId percent-encoded"
);
assert.match(method, /"DELETE"/, "hardDelete issues DELETE");
assert.match(method, /\[204\]/, "hardDelete declares [204] as its success status");

assert.ok(
  packageJson.scripts["test:notifications-hard-delete"],
  "package.json registers test:notifications-hard-delete"
);
assert.ok(packageJson.scripts["test:notifications"], "package.json includes aggregate test:notifications script");
assert.ok(
  packageJson.scripts["test:notifications"].includes("npm run test:notifications-hard-delete"),
  "test:notifications runs test:notifications-hard-delete"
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
