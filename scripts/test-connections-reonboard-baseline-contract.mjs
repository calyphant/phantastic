import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const connectionApi = readFileSync("src/lib/api/engine/connection.ts", "utf8");
const typesSource = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for ConnectionApi#reonboardBaseline: this is the most
// dangerous route in the domain (destroys migration lineage), so its contract
// checks the specific things that make it safe to call from the frontend:
// the reason field is actually validated with a real minimum length, 409 is
// deliberately accepted as an in-band, non-throwing outcome (not misused as a
// generic "the server thinks this is a client error" status), and the
// classifier does not claim to expose a distinct "conflict" branch it can
// never actually reach through this endpoint's status configuration --
// independent of connections.md.

const method = matchMethodBlock(connectionApi, /\n {2}reonboardBaseline\(/);
assert.match(method, /mergeValidationResults\(\s*validateConnectionIdInput\(connectionId\),\s*validateReonboardBaselineInput\(body\)\s*\)/, "reonboardBaseline merges id validation with reason validation");
assert.match(method, /`\$\{CONNECTIONS_BASE\}\/\$\{encodeURIComponent\(connectionId\)\}\/baseline\/reonboard`/, "reonboardBaseline targets {base}/{id}/baseline/reonboard");
assert.match(method, /method:\s*"POST"/, "reonboardBaseline issues POST");
assert.match(method, /body,/, "reonboardBaseline forwards the reason body (unlike the other baseline/ping/refresh/heartbeat actions)");
assert.match(method, /expectedStatuses:\s*\[200, 409\]/, "reonboardBaseline explicitly accepts both 200 and 409 as non-throwing outcomes -- 409 carries the failure detail in the response body's baseline_state, not as a rejected ApiResult");

// validateReonboardBaselineInput: a real minimum length gate, not a truthy check --
// this is the operator-facing audit trail and must not accept a throwaway reason.
const validator = matchMethodBlock(connectionApi, /function validateReonboardBaselineInput\(/);
assert.match(validator, /typeof body\.reason !== "string"/, "validateReonboardBaselineInput rejects a non-string reason");
assert.match(validator, /body\.reason\.trim\(\)\.length < 8/, "validateReonboardBaselineInput enforces a real 8-character minimum (trimmed, so whitespace padding can't satisfy it)");
assert.match(validator, /body\.reason\.length > 2000/, "validateReonboardBaselineInput enforces the 2000-character ceiling");

// classifyReonboardBaselineFailure is declared as ConnectionDeleteFailureType
// plus "validation" -- and must NOT include a "baseline_conflict" branch,
// because the route's own expectedStatuses config means a 409 response is
// resolved as ok: true, so classifyReonboardBaselineFailure (which only runs
// against a genuine ApiFailure) can never see status 409 in practice. A
// "baseline_conflict" branch here would be dead, misleading code implying a
// codepath that is structurally unreachable through this method.
const failureTypeDecl = matchDeclaration(typesSource, /export type ConnectionReonboardBaselineFailureType =/);
assert.doesNotMatch(failureTypeDecl, /"baseline_conflict"/, "ConnectionReonboardBaselineFailureType does not declare an unreachable baseline_conflict branch given expectedStatuses: [200, 409]");
assert.match(failureTypeDecl, /ConnectionDeleteFailureType/, "ConnectionReonboardBaselineFailureType is built on ConnectionDeleteFailureType (share-guest/role/not-found all still apply)");
assert.match(failureTypeDecl, /"validation"/, "ConnectionReonboardBaselineFailureType includes validation (the reason field can fail client-side checks)");

const classifier = matchMethodBlock(connectionApi, /\n {2}classifyReonboardBaselineFailure\(/);
assert.match(classifier, /validation: true/, "classifyReonboardBaselineFailure enables validation classification");
assert.match(classifier, /shareGuest: true/, "classifyReonboardBaselineFailure enables share-guest classification");
assert.match(classifier, /insufficientRole: true/, "classifyReonboardBaselineFailure enables insufficient-role classification (owner/admin only)");
assert.match(classifier, /notFound: true/, "classifyReonboardBaselineFailure enables not-found classification");

// The classifier options object itself must not carry a baselineConflict flag
// anywhere in the file -- guards against the dead branch being reintroduced.
assert.doesNotMatch(connectionApi, /baselineConflict/, "connection.ts does not define or reference a baselineConflict classifier option (it would be unreachable given expectedStatuses: [200, 409])");

assert.ok(packageJson.scripts["test:connections-reonboard-baseline"], "package.json registers test:connections-reonboard-baseline");
assert.ok(packageJson.scripts["test:connections"], "package.json includes aggregate test:connections script");
assert.ok(
  packageJson.scripts["test:connections"].includes("npm run test:connections-reonboard-baseline"),
  "test:connections runs test:connections-reonboard-baseline"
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
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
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
