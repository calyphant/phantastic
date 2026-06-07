import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

assert.match(usersDoc, /#### DELETE \/me\/api-keys\/\{key_id\}/);
assert.match(usersDoc, /Revocation is a soft delete/);
assert.match(usersDoc, /Accepts `key_id` as the only route input/);
assert.match(usersDoc, /Does not accept a request body or query parameters/);
assert.match(usersDoc, /Response — `204 No Content`/);
assert.match(usersDoc, /No response body/);
assert.match(usersDoc, /`key_id` \| UUID string \| Yes/);
for (const status of ["204", "401", "403", "404", "422", "500", "503"]) {
  assert.match(usersDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Authorization header missing.",
  "Token has expired.",
  "Invalid token.",
  "Invalid token type. Use an access token.",
  "User is no longer active.",
  "User, workspace, or membership is no longer active.",
  "Token has been revoked.",
  "Workspace is no longer active.",
  "Workspace token has been revoked.",
  "Invalid or expired API key.",
  "Invalid or expired share guest session.",
  "Share-link guests cannot perform account operations.",
  "Account is not verified. API access is suspended.",
  "API key not found.",
  "Database not ready.",
]) {
  assert.ok(usersDoc.includes(detail), `doc includes error detail ${detail}`);
}

const failureType = matchDeclaration(types, /export type UserDeleteApiKeyFailureType =/);
for (const failure of ["api_key_not_found", "validation", "unknown"]) {
  assert.ok(failureType.includes(`"${failure}"`), `failure type includes ${failure}`);
}
assert.match(failureType, /UserAccountAuthFailureType/);
assert.doesNotMatch(failureType, /workspace_context_required|workspace_scope_mismatch/);

const deleteApiKey = matchBlock(
  usersApi,
  /  deleteApiKey\(\n\s+keyId: string,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<void>> \{/
);
assert.match(deleteApiKey, /validateApiKeyIdInput\(keyId\)/);
assert.match(deleteApiKey, /validationFailure<void>/);
assert.match(deleteApiKey, /`\$\{USERS_BASE\}\/me\/api-keys\/\$\{encodeURIComponent\(keyId\)\}`/);
assert.match(deleteApiKey, /method: "DELETE"/);
assert.match(deleteApiKey, /token: credential/);
assert.match(deleteApiKey, /auth: credential === undefined/);
assert.match(deleteApiKey, /signal,/);
assert.match(deleteApiKey, /expectedStatuses: \[204\]/);
assert.doesNotMatch(deleteApiKey, /body:/);

const classifier = matchBlock(
  usersApi,
  /  classifyDeleteApiKeyFailure\(failure: ApiFailure\): UserDeleteApiKeyFailureType \{/
);
assert.match(classifier, /classifyAccountAuthFailure\(failure\)/);
assert.match(classifier, /API key not found\./);
assert.match(classifier, /return "api_key_not_found"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);

const validator = matchBlock(
  usersApi,
  /function validateApiKeyIdInput\(keyId: string\): ValidationResult \{/
);
assert.match(validator, /key_id must be a UUID string/);
assert.match(validator, /key_id must be a valid UUID/);
assert.match(validator, /UUID_PATTERN/);

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  if (open === -1) return matchDeclaration(source, startPattern);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail(`Missing closing brace for: ${startPattern}`);
}
