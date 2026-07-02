import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#updateConnection (and its `update()`
// alias): verifies the method compacts + validates its body, merges id
// validation with body validation, hits the right route/verb/status, and
// classifies the full set of failure modes a partial update can hit --
// independent of connections.md.

const alias = matchMethodBlock(connectionApi, /\n {2}update\(/);
assert.match(alias, /return this\.updateConnection\(connectionId, body, credential, signal\);/, "update() delegates to updateConnection()");

const method = matchMethodBlock(connectionApi, /\n {2}updateConnection\(/);
assert.match(method, /compactConnectionUpdateRequest\(body\)/, "updateConnection compacts the request body before validating/sending");
assert.match(method, /mergeValidationResults\(\s*validateConnectionIdInput\(connectionId\),\s*validateUpdateConnectionInput\(requestBody\)\s*\)/, "updateConnection merges id validation with body validation into a single result");
assert.match(method, /`\$\{CONNECTIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}`/, "updateConnection builds its URL from CONNECTIONS_BASE plus a percent-encoded id");
assert.match(method, /method:\s*"PATCH"/, "updateConnection issues PATCH (partial update semantics, not PUT)");
assert.match(method, /expectedStatuses:\s*\[200\]/, "updateConnection expects 200");

// compactConnectionUpdateRequest strips undefined values so a caller can pass
// e.g. { name: undefined, keep_alive_enabled: true } without accidentally
// sending an explicit null-ish name field.
const compactor = matchMethodBlock(connectionApi, /function compactConnectionUpdateRequest\(/);
assert.match(compactor, /value !== undefined/, "compactConnectionUpdateRequest filters out undefined-valued fields");

// Client-side validation: requires at least one field, reuses keep-alive bounds.
const validator = matchMethodBlock(connectionApi, /function validateUpdateConnectionInput\(/);
assert.match(validator, /Object\.keys\(body as Record<string, unknown>\)\.length === 0/, "validateUpdateConnectionInput rejects an empty patch (nothing to update)");
assert.match(validator, /body\.name !== undefined/, "validateUpdateConnectionInput only checks name bounds when name is actually provided (partial update)");
assert.match(validator, /validateKeepAliveFields\(body, errors\)/, "validateUpdateConnectionInput validates keep-alive fields");

// classifyUpdateFailure: the update route can hit auth, role, keep-alive tier,
// not-found, and duplicate-name/slug conflicts.
const classifier = matchMethodBlock(connectionApi, /\n {2}classifyUpdateFailure\(/);
for (const flag of ["validation: true", "shareGuest: true", "insufficientRole: true", "keepAliveTier: true", "notFound: true", "duplicate: true"]) {
  assert.match(classifier, new RegExp(flag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `classifyUpdateFailure enables ${flag}`);
}
assert.doesNotMatch(classifier, /connectionTest: true/, "classifyUpdateFailure does not classify connection-test failures (update does not re-test the URL)");

assert.ok(packageJson.scripts["test:connections-update"], "package.json registers test:connections-update");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-update"),
  "test:connections runs test:connections-update"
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
