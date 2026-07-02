import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const notificationsApi = readFileSync("src/lib/api/platform/notifications.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for NotificationsApi#pin: this is a convenience
// wrapper over setPin() that takes a boolean instead of a request-shaped
// object. Verifies it forwards to setPin with the exact same signature
// (notificationId, token, signal) and wraps pinState into the correct
// request body shape -- independent of how notifications.md happens to word
// it (the doc is fragile and not the source of truth for this).

const method = matchMethodBlock(notificationsApi, /\n {2}pin\(/);

assert.match(method, /this\.setPin\(/, "pin delegates to setPin()");
assert.match(
  method,
  /this\.setPin\(\s*notificationId,\s*\{ pin_state: pinState \},\s*token,\s*signal\s*\)/,
  "pin forwards notificationId/token/signal and wraps pinState as { pin_state: pinState }"
);
assert.doesNotMatch(method, /this\.authed/, "pin must not bypass setPin() and call authed() directly (would duplicate the route)");

const signature = matchDeclaration(notificationsApi, /\n {2}pin\(/);
assert.match(signature, /pinState: boolean/, "pin accepts a plain boolean, not a request object");

assert.ok(
  packageJson.scripts["test:notifications-pin"],
  "package.json registers test:notifications-pin"
);
assert.ok(packageJson.scripts["test:notifications"], "package.json includes aggregate test:notifications script");
assert.ok(
  packageJson.scripts["test:notifications"].includes("npm run test:notifications-pin"),
  "test:notifications runs test:notifications-pin"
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
