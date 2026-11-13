import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const queryApi = readFileSync("src/lib/api/engine/query.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

// Correctness contract for QueryApi#classifyFailure: verifies every status
// branch is reachable, checked in an order that can't shadow a more specific
// case, and returns a value actually declared on QueryFailureType --
// independent of query.md.

const classifier = matchMethodBlock(queryApi, /\n {2}classifyFailure\(/);
assert.match(classifier, /classifyFailure\(failure: ApiFailure\): QueryFailureType/, "classifyFailure is typed to return QueryFailureType");

// 401 must be checked and return unauthorized.
assert.match(classifier, /failure\.meta\.status === 401\)\s*return "unauthorized"/, "classifyFailure returns unauthorized for a 401");

// 403 must disambiguate workspace_required vs forbidden using detail text --
// a bare `status === 403` check would conflate the two 403 causes the backend
// documents (missing workspace context vs. e.g. PID ownership violation).
assert.match(classifier, /failure\.meta\.status === 403\)/, "classifyFailure has a 403 branch");
const forbiddenBranch = classifier.slice(classifier.search(/failure\.meta\.status === 403\)/));
assert.match(forbiddenBranch, /detailText\(failure\.error\.detail\)\?\.toLowerCase\(\)\.includes\("workspace"\)/, "the 403 branch disambiguates workspace_required from forbidden by checking the detail text for \"workspace\"");
assert.match(forbiddenBranch, /"workspace_required"/, "the 403 branch can return workspace_required");
assert.match(forbiddenBranch, /"forbidden"/, "the 403 branch can return forbidden");

// 404 -> not_found.
assert.match(classifier, /failure\.meta\.status === 404\)\s*return "not_found"/, "classifyFailure returns not_found for a 404");

// 400 -> bad_request. This must be checked (explain's malformed-input case
// -- pre-wrapped EXPLAIN, multi-statement input) or it silently falls through
// to "unknown" and the caller loses the backend's detail message.
assert.match(classifier, /failure\.meta\.status === 400\)\s*return "bad_request"/, "classifyFailure returns bad_request for a 400");

// 422 -> validation, 503 -> service_unavailable.
assert.match(classifier, /failure\.meta\.status === 422\)\s*return "validation"/, "classifyFailure returns validation for a 422");
assert.match(classifier, /failure\.meta\.status === 503\)\s*return "service_unavailable"/, "classifyFailure returns service_unavailable for a 503");

// Fallback must be an explicit "unknown", not undefined.
assert.match(classifier, /return "unknown";\s*\n\s*\}$/, "classifyFailure ends with an explicit unknown fallback");

// Ordering: 401 and 403 must be checked before the 400/404/422/503 checks
// that follow them in the branch list, since they're structurally mutually
// exclusive on failure.meta.status but the assertion above only proves each
// branch individually returns the right thing -- this proves they don't
// shadow each other by appearing out of the order the source declares them.
const order = ["401", "403", "404", "400", "422", "503"].map((code) =>
  classifier.search(new RegExp(`failure\\.meta\\.status === ${code}\\)`))
);
assert.ok(order.every((index) => index !== -1), "sanity: every status branch was found");
for (let i = 1; i < order.length; i += 1) {
  assert.ok(order[i - 1] < order[i], `classifyFailure checks status ${["401", "403", "404", "400", "422", "503"][i - 1]} before ${["401", "403", "404", "400", "422", "503"][i]}`);
}

// Every string literal classifyFailure can return must be declared on
// QueryFailureType, and every QueryFailureType literal must be reachable --
// catches drift in either direction between the classifier and the type.
const returnedLiterals = [
  ...classifier.matchAll(/return "([a-z_]+)";/g),
  ...classifier.matchAll(/[?:]\s*"([a-z_]+)"/g),
].map(([, value]) => value);
assert.ok(returnedLiterals.length >= 6, "sanity: parsed a substantial number of return literals from classifyFailure");
const typeDecl = matchDeclaration(types, /export type QueryFailureType =/);
const declaredLiterals = [...typeDecl.matchAll(/"([a-z_]+)"/g)].map(([, value]) => value);
for (const literal of returnedLiterals) {
  assert.ok(declaredLiterals.includes(literal), `classifyFailure's "${literal}" return value is declared on QueryFailureType`);
}
for (const literal of declaredLiterals) {
  assert.ok(returnedLiterals.includes(literal), `QueryFailureType's "${literal}" is actually reachable from classifyFailure (not dead)`);
}

// isQueryPidOwnershipFailure/isQueryWorkspaceRequiredFailure (errors.ts) must
// be mutually exclusive on a 403: the backend's only two documented 403
// causes are missing workspace context and PID ownership violation, so
// "not workspace-required" must be the sole other case, not an independent
// unrelated check that could double-count or miss a 403.
const errorsSource = readFileSync("src/lib/api/errors.ts", "utf8");
const pidOwnershipFn = matchMethodBlock(errorsSource, /function isQueryPidOwnershipFailure\(/);
assert.match(pidOwnershipFn, /failure\.error\.status === 403 && !isQueryWorkspaceRequiredFailure\(failure\)/, "isQueryPidOwnershipFailure is defined as: 403 and NOT workspace-required (the only other documented 403 cause)");

assert.ok(packageJson.scripts["test:query-errors"], "package.json registers test:query-errors");
assert.ok(
  packageJson.scripts["test:query"].includes("npm run test:query-errors"),
  "test:query runs test:query-errors"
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
