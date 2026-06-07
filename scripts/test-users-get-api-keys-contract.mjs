import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

assert.match(usersDoc, /#### GET \/me\/api-keys/);
assert.match(
  usersDoc,
  /returns key metadata only; it never returns the raw API key or stored key hash/
);
assert.match(usersDoc, /Does not accept a request body, query parameters, or path parameters/);
assert.match(usersDoc, /Returns an empty `api_keys` array when no active keys match/);
assert.match(usersDoc, /Does not expose `key_hash`, raw key material/);
assert.match(usersDoc, /Response — `200 OK`/);
for (const field of [
  "api_keys",
  "api_keys[].id",
  "api_keys[].name",
  "api_keys[].preview",
  "api_keys[].workspace_id",
  "api_keys[].last_used_at",
  "api_keys[].expires_at",
  "api_keys[].created_at",
]) {
  assert.ok(usersDoc.includes(`\`${field}\``), `doc includes ${field}`);
}
for (const status of ["200", "401", "403", "500", "503"]) {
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
  "Database not ready.",
]) {
  assert.ok(usersDoc.includes(detail), `doc includes error detail ${detail}`);
}

const apiKey = matchBlock(types, /export interface UserApiKey \{/);
for (const field of [
  "id: string;",
  "name: string;",
  "preview: string;",
  "workspace_id: string;",
  "last_used_at: string | null;",
  "expires_at: string | null;",
  "created_at: string;",
]) {
  assert.ok(apiKey.includes(field), `api key includes ${field}`);
}
assert.doesNotMatch(apiKey, /key_hash|raw|secret/);

const response = matchBlock(types, /export interface UserApiKeysResponse \{/);
assert.match(response, /api_keys: UserApiKey\[\];/);

const failureType = matchDeclaration(types, /export type UserApiKeysFailureType =/);
assert.match(failureType, /UserAccountAuthFailureType \| "unknown"/);
assert.doesNotMatch(failureType, /validation|user_not_found|file_too_large/);

const getApiKeys = matchBlock(
  usersApi,
  /  getApiKeys\(\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<UserApiKeysResponse>> \{/
);
assert.match(getApiKeys, /`\$\{USERS_BASE\}\/me\/api-keys`/);
assert.match(getApiKeys, /method: "GET"/);
assert.match(getApiKeys, /token: credential/);
assert.match(getApiKeys, /auth: credential === undefined/);
assert.match(getApiKeys, /signal,/);
assert.match(getApiKeys, /expectedStatuses: \[200\]/);
assert.doesNotMatch(getApiKeys, /body:/);

const classifier = matchBlock(
  usersApi,
  /  classifyApiKeysFailure\(failure: ApiFailure\): UserApiKeysFailureType \{/
);
assert.match(classifier, /classifyAccountAuthFailure\(failure\)/);
assert.match(classifier, /return accountAuthFailure/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(classifier, /422|validation|user_not_found/);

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
