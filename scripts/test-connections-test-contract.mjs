import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#testConnection (and its `test()` alias):
// verifies the method validates its input, hits the right route with the right
// verb/status, and classifies failures with a dedicated classifier -- independent
// of how connections.md happens to word it (the doc is fragile and not the
// source of truth for this).

const alias = matchMethodBlock(connectionApi, /\n {2}test\(/);
assert.match(alias, /return this\.testConnection\(\{ url \}, credential, signal\);/, "test() delegates to testConnection() with a { url } body");

const method = matchMethodBlock(connectionApi, /\n {2}testConnection\(/);
assert.match(method, /validateTestConnectionInput\(body\)/, "testConnection validates its body before calling the network");
assert.match(method, /this\.client\.request<ConnectionTestResponse>\(`\$\{CONNECTIONS_BASE\}\/test`/, "testConnection posts to CONNECTIONS_BASE/test");
assert.match(method, /method:\s*"POST"/, "testConnection issues POST");
assert.match(method, /expectedStatuses:\s*\[200\]/, "testConnection expects 200 only");
assert.match(method, /token: credential/, "testConnection forwards the caller's credential");
assert.match(method, /auth: credential === undefined/, "testConnection defers to the ambient token when no credential is passed");

// Client-side validation: url is required and must be a non-empty string.
const validator = matchFunctionBlock(connectionApi, /function validateTestConnectionInput\(/);
assert.match(validator, /typeof body\.url !== "string"/, "validateTestConnectionInput rejects a non-string url");
assert.match(validator, /body\.url\.trim\(\)\.length === 0/, "validateTestConnectionInput rejects a blank url");

// classifyTestFailure: dedicated classifier, only auth + share-guest + validation apply.
const classifier = matchMethodBlock(connectionApi, /\n {2}classifyTestFailure\(/);
assert.match(classifier, /validation: true/, "classifyTestFailure enables validation classification");
assert.match(classifier, /shareGuest: true/, "classifyTestFailure enables share-guest classification");
assert.doesNotMatch(classifier, /duplicate: true/, "classifyTestFailure does not classify conflicts (there is nothing to conflict with on a stateless test)");
assert.doesNotMatch(classifier, /keepAliveTier: true/, "classifyTestFailure does not classify keep-alive tier failures (create-only concern)");
assert.doesNotMatch(classifier, /notFound: true/, "classifyTestFailure does not classify not-found (there is no resource id on this route)");

// classifyTestResult: success/warning/error trichotomy over a successful response body.
const resultClassifier = matchMethodBlock(connectionApi, /\n {2}classifyTestResult\(/);
assert.match(resultClassifier, /if \(!result\.success\) return "error";/, "classifyTestResult treats success: false as error");
assert.match(resultClassifier, /result\.was_sleeping/, "classifyTestResult treats was_sleeping as a warning signal");
assert.match(resultClassifier, /privilege_warnings\.length \?\? 0\) > 0/, "classifyTestResult treats non-empty privilege_warnings as a warning signal");

assert.ok(packageJson.scripts["test:connections-test"], "package.json registers test:connections-test");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-test"),
  "test:connections runs test:connections-test"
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

function matchFunctionBlock(source, startPattern) {
  return matchMethodBlock(source, startPattern);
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
