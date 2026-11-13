import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#createConnection (and its `create()`
// alias): verifies the method strips undefined fields, validates its body,
// hits the right route/verb/status, and classifies every documented-in-code
// failure mode -- independent of how connections.md happens to word it.

const alias = matchMethodBlock(connectionApi, /\n {2}create\(/);
assert.match(alias, /return this\.createConnection\(body, credential, signal\);/, "create() delegates to createConnection()");

const method = matchMethodBlock(connectionApi, /\n {2}createConnection\(/);
assert.match(method, /compactConnectionCreateRequest\(body\)/, "createConnection compacts the request body before validating/sending");
assert.match(method, /validateCreateConnectionInput\(requestBody\)/, "createConnection validates the compacted body");
assert.match(method, /this\.client\.request<ConnectionResponse>\(CONNECTIONS_BASE,/, "createConnection posts to CONNECTIONS_BASE");
assert.match(method, /method:\s*"POST"/, "createConnection issues POST");
assert.match(method, /expectedStatuses:\s*\[201\]/, "createConnection expects 201 (create semantics, not 200)");

// compactConnectionCreateRequest strips undefined values instead of forwarding them.
const compactor = matchMethodBlock(connectionApi, /function compactConnectionCreateRequest\(/);
assert.match(compactor, /value !== undefined/, "compactConnectionCreateRequest filters out undefined-valued fields");

// Client-side validation: reuses the test validator, adds name bounds + keep-alive bounds.
const validator = matchMethodBlock(connectionApi, /function validateCreateConnectionInput\(/);
assert.match(validator, /validateTestConnectionInput\(body\)\.errors/, "validateCreateConnectionInput reuses url validation from the test route");
assert.match(validator, /body\.name\.trim\(\)\.length < 1 \|\| body\.name\.length > 120/, "validateCreateConnectionInput enforces the 1-120 char name bound");
assert.match(validator, /validateKeepAliveFields\(body, errors\)/, "validateCreateConnectionInput validates keep-alive fields");

const keepAliveValidator = matchMethodBlock(connectionApi, /function validateKeepAliveFields\(/);
assert.match(keepAliveValidator, /typeof body\.keep_alive_enabled !== "boolean"/, "validateKeepAliveFields rejects a non-boolean keep_alive_enabled");
assert.match(keepAliveValidator, /keep_alive_interval_seconds < 60/, "validateKeepAliveFields enforces the 60s floor");
assert.match(keepAliveValidator, /keep_alive_interval_seconds > 3600/, "validateKeepAliveFields enforces the 3600s ceiling");

// classifyCreateFailure: the richest classifier on this domain -- every failure
// mode the create route can actually produce must be enabled.
const classifier = matchMethodBlock(connectionApi, /\n {2}classifyCreateFailure\(/);
for (const flag of ["validation: true", "shareGuest: true", "duplicate: true", "keepAliveTier: true", "connectionTest: true"]) {
  assert.match(classifier, new RegExp(flag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `classifyCreateFailure enables ${flag}`);
}
assert.doesNotMatch(classifier, /notFound: true/, "classifyCreateFailure does not classify not-found (there is no existing resource id on a create call)");

assert.ok(packageJson.scripts["test:connections-create"], "package.json registers test:connections-create");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-create"),
  "test:connections runs test:connections-create"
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
