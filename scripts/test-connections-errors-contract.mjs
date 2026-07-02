import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const errorsSource = readFileSync("src/lib/api/errors.ts", "utf8");
const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for the connections-domain failure detectors in
// errors.ts: isConnectionShareGuestFailure, isConnectionKeepAliveTierFailure,
// isConnectionTestFailedFailure, isConnectionDuplicateFailure, and
// isConnectionNotFoundFailure. These exist so the connections domain follows
// the same shared-detector convention as AI/Query/System instead of keeping
// all of its status/detail matching bottled up privately inside
// connection.ts -- independent of connections.md.

const detectorNames = [
  "isConnectionShareGuestFailure",
  "isConnectionKeepAliveTierFailure",
  "isConnectionTestFailedFailure",
  "isConnectionDuplicateFailure",
  "isConnectionNotFoundFailure",
];

// 1. Every detector is exported exactly once from errors.ts.
for (const name of detectorNames) {
  const occurrences = errorsSource.match(new RegExp(`export function ${name}\\(`, "g")) ?? [];
  assert.equal(occurrences.length, 1, `${name} is exported exactly once from errors.ts`);
}

// 2. Share-guest and keep-alive-tier detectors both gate on 403 and match a
// case-insensitive substring of the detail text -- these two must stay
// distinguishable from each other (both are 403s) purely by their string check.
const shareGuestFn = matchFunctionBlock(errorsSource, /export function isConnectionShareGuestFailure\(/);
assert.match(shareGuestFn, /failure\.meta\.status === 403/, "isConnectionShareGuestFailure gates on status 403");
assert.match(shareGuestFn, /detail\.includes\("share"\)/, "isConnectionShareGuestFailure matches the \"share\" substring");
assert.match(shareGuestFn, /\.toLowerCase\(\)/, "isConnectionShareGuestFailure lowercases the detail before matching (case-insensitive)");

const keepAliveFn = matchFunctionBlock(errorsSource, /export function isConnectionKeepAliveTierFailure\(/);
assert.match(keepAliveFn, /failure\.meta\.status === 403/, "isConnectionKeepAliveTierFailure gates on status 403");
assert.match(keepAliveFn, /detail\.includes\("keep-alive"\)/, "isConnectionKeepAliveTierFailure matches the \"keep-alive\" substring");
assert.match(keepAliveFn, /\.toLowerCase\(\)/, "isConnectionKeepAliveTierFailure lowercases the detail before matching (case-insensitive)");

// 3. Connection-test-failed detector gates on 422 and a detail *prefix* (not a
// substring) -- the backend always leads with "Connection test failed:", and
// loosening this to a substring match risks false positives on unrelated 422s
// that happen to mention the phrase elsewhere in a longer message.
const testFailedFn = matchFunctionBlock(errorsSource, /export function isConnectionTestFailedFailure\(/);
assert.match(testFailedFn, /failure\.meta\.status === 422/, "isConnectionTestFailedFailure gates on status 422");
assert.match(testFailedFn, /detail\.startsWith\("Connection test failed:"\)/, "isConnectionTestFailedFailure matches a detail prefix, not a loose substring");

// 4. Duplicate and not-found detectors are pure status checks (409 / 404
// respectively) -- no detail-string logic needed since the backend has no
// other 409/404 meaning in this domain.
const duplicateFn = matchFunctionBlock(errorsSource, /export function isConnectionDuplicateFailure\(/);
assert.match(duplicateFn, /return failure\.meta\.status === 409;/, "isConnectionDuplicateFailure is a pure 409 status check");

const notFoundFn = matchFunctionBlock(errorsSource, /export function isConnectionNotFoundFailure\(/);
assert.match(notFoundFn, /return failure\.meta\.status === 404;/, "isConnectionNotFoundFailure is a pure 404 status check");

// 5. connection.ts actually imports and calls every one of these detectors --
// catches a detector being added to errors.ts but never wired up, or
// connection.ts silently reverting to inline status/detail checks that drift
// from the shared implementation.
const importBlock = matchBlock(connectionApi, /^import \{\n {2}detailText,/m);
for (const name of detectorNames) {
  assert.match(importBlock, new RegExp(`\\b${name}\\b`), `connection.ts imports ${name} from ../errors`);
  assert.match(connectionApi, new RegExp(`${name}\\(failure\\)`), `connection.ts actually calls ${name}(failure)`);
}

// 6. connection.ts's own classifyConnectionFailure must not re-implement the
// same status/substring checks inline once the shared detector exists --
// this would be silent duplication that could drift out of sync with errors.ts.
const classifyFn = matchFunctionBlock(connectionApi, /function classifyConnectionFailure\(/);
assert.doesNotMatch(classifyFn, /detail\?\.toLowerCase\(\)\.includes\("share"\)/, "classifyConnectionFailure does not re-implement share-guest detection inline (must delegate to isConnectionShareGuestFailure)");
assert.doesNotMatch(classifyFn, /detail\?\.toLowerCase\(\)\.includes\("keep-alive"\)/, "classifyConnectionFailure does not re-implement keep-alive-tier detection inline (must delegate to isConnectionKeepAliveTierFailure)");
assert.doesNotMatch(classifyFn, /detail\?\.startsWith\("Connection test failed:"\)/, "classifyConnectionFailure does not re-implement connection-test-failed detection inline (must delegate to isConnectionTestFailedFailure)");

assert.ok(packageJson.scripts["test:connections-errors"], "package.json registers test:connections-errors");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-errors"),
  "test:connections runs test:connections-errors"
);

function matchFunctionBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing function start: ${startPattern}`);
  const openParenIndex = source.indexOf("(", start);
  const closeParenIndex = findMatchingParen(source, openParenIndex);
  const open = source.indexOf("{", closeParenIndex);
  assert.notEqual(open, -1, `Missing function body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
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
