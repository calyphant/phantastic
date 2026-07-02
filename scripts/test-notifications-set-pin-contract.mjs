import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const notificationsApi = readFileSync("src/lib/api/platform/notifications.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for NotificationsApi#setPin: verifies the method
// issues the right HTTP verb, hits the right URL template, sends the pin
// request body, and delegates through authed() with the right status
// expectations -- independent of how notifications.md happens to word it
// (the doc is fragile and not the source of truth for this).

const method = matchMethodBlock(notificationsApi, /\n {2}setPin\(/);

assert.match(method, /this\.authed<NotificationPinResponse>\(/, "setPin delegates to authed()");
assert.match(
  method,
  /`\/\$\{encodeURIComponent\(notificationId\)\}\/pin`/,
  "setPin uses expected path template with notificationId percent-encoded"
);
assert.match(method, /"PATCH"/, "setPin issues PATCH");
assert.match(method, /,\s*body\s*\)/, "setPin passes the request body through to authed()");
assert.doesNotMatch(method, /\[\s*(?:201|204|202)\s*\]/, "setPin does not silently accept a non-200 status as success (relies on authed()'s default [200])");

const signature = matchDeclaration(notificationsApi, /\n {2}setPin\(/);
assert.match(signature, /body: NotificationPinRequest/, "setPin accepts a typed NotificationPinRequest body");

assert.ok(
  packageJson.scripts["test:notifications-set-pin"],
  "package.json registers test:notifications-set-pin"
);
assert.ok(packageJson.scripts["test:notifications"], "package.json includes aggregate test:notifications script");
assert.ok(
  packageJson.scripts["test:notifications"].includes("npm run test:notifications-set-pin"),
  "test:notifications runs test:notifications-set-pin"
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
