import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

assert.match(usersDoc, /#### POST \/me\/api-keys/);
assert.match(usersDoc, /raw key secret is returned exactly once/);
assert.match(
  usersDoc,
  /Accepts a JSON body with `name`, optional `expires_at`, and optional `workspace_id` only/
);
assert.match(usersDoc, /Requires `name` to be 1–120 characters/);
assert.match(usersDoc, /Requires `expires_at`, when provided, to be a future datetime/);
assert.match(usersDoc, /Response — `201 Created`/);
assert.match(usersDoc, /The `key` value is returned only in this creation response/);
for (const field of ["name", "expires_at", "workspace_id", "id", "key", "preview", "warning"]) {
  assert.ok(usersDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["201", "400", "401", "403", "422", "500", "503"]) {
  assert.match(usersDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
for (const detail of [
  "Workspace context is required.",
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
  "API key scope cannot differ from the authenticated workspace.",
  "Not a member of the requested workspace.",
  "Database not ready.",
]) {
  assert.ok(usersDoc.includes(detail), `doc includes error detail ${detail}`);
}

const request = matchBlock(types, /export interface UserCreateApiKeyRequest \{/);
assert.match(request, /name: string;/);
assert.match(request, /expires_at\?: string \| null;/);
assert.match(request, /workspace_id\?: string;/);
assert.doesNotMatch(request, /key|preview|warning|created_at|last_used_at/);

const response = matchBlock(types, /export interface UserCreateApiKeyResponse \{/);
for (const field of [
  "id: string;",
  "name: string;",
  "workspace_id: string;",
  "key: string;",
  "preview: string;",
  "warning: string;",
]) {
  assert.ok(response.includes(field), `response includes ${field}`);
}
assert.doesNotMatch(response, /last_used_at|expires_at|created_at|key_hash/);

const failureType = matchDeclaration(types, /export type UserCreateApiKeyFailureType =/);
for (const failure of [
  "workspace_context_required",
  "workspace_scope_mismatch",
  "workspace_membership_missing",
  "validation",
  "unknown",
]) {
  assert.ok(failureType.includes(`"${failure}"`), `failure type includes ${failure}`);
}
assert.match(failureType, /UserAccountAuthFailureType/);

const createApiKey = matchBlock(
  usersApi,
  /  createApiKey\(\n\s+body: UserCreateApiKeyRequest,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<UserCreateApiKeyResponse>> \{/
);
assert.match(createApiKey, /compactCreateApiKeyRequest\(body\)/);
assert.match(createApiKey, /validateCreateApiKeyInput\(requestBody\)/);
assert.match(createApiKey, /validationFailure<UserCreateApiKeyResponse>/);
assert.match(createApiKey, /`\$\{USERS_BASE\}\/me\/api-keys`/);
assert.match(createApiKey, /method: "POST"/);
assert.match(createApiKey, /body: requestBody/);
assert.match(createApiKey, /token: credential/);
assert.match(createApiKey, /auth: credential === undefined/);
assert.match(createApiKey, /signal,/);
assert.match(createApiKey, /expectedStatuses: \[201\]/);

const classifier = matchBlock(
  usersApi,
  /  classifyCreateApiKeyFailure\(failure: ApiFailure\): UserCreateApiKeyFailureType \{/
);
assert.match(classifier, /classifyAccountAuthFailure\(failure\)/);
assert.match(classifier, /Workspace context is required\./);
assert.match(classifier, /return "workspace_context_required"/);
assert.match(classifier, /API key scope cannot differ from the authenticated workspace\./);
assert.match(classifier, /return "workspace_scope_mismatch"/);
assert.match(classifier, /Not a member of the requested workspace\./);
assert.match(classifier, /return "workspace_membership_missing"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);

const compact = matchBlock(
  usersApi,
  /function compactCreateApiKeyRequest\(body: UserCreateApiKeyRequest\): UserCreateApiKeyRequest \{/
);
assert.match(compact, /value !== undefined/);

const validator = matchBlock(
  usersApi,
  /function validateCreateApiKeyInput\(body: UserCreateApiKeyRequest\): ValidationResult \{/
);
for (const expected of [
  "name is required",
  "name cannot be null",
  "name must be a string",
  "name must be at least 1 character",
  "name must be at most 120 characters",
  "expires_at must be an ISO 8601 datetime string or null",
  "expires_at must be a valid ISO 8601 datetime",
  "expires_at must include an explicit timezone offset",
  "expires_at must be in the future",
  "workspace_id cannot be null",
  "workspace_id must be a UUID string",
  "workspace_id must be a valid UUID",
]) {
  assert.ok(validator.includes(expected), `validator includes ${expected}`);
}
assert.match(validator, /supportedFields/);
assert.match(validator, /EXPLICIT_TIMEZONE_PATTERN/);
assert.match(validator, /UUID_PATTERN/);
assert.match(validator, /Date\.parse\(expiresAt\)/);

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
