import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const client = readFileSync("src/lib/api/client.ts", "utf8");

assert.match(usersDoc, /#### DELETE \/me/);
assert.match(
  usersDoc,
  /Requires `Authorization: Bearer <access_token>` from an interactive account session\./
);
assert.match(usersDoc, /Does not accept API-key authentication/);
assert.match(usersDoc, /Does not accept share-link guest sessions\./);
assert.match(usersDoc, /Does not accept a request body, query parameters, or path parameters\./);
assert.match(usersDoc, /Response — `204 No Content`/);
assert.match(usersDoc, /Interactive access token required for account deletion\./);
assert.match(usersDoc, /Custom avatar cleanup failed; account deletion was not completed\./);

assert.match(client, /if \(response\.status === 204\)/);
assert.match(client, /return \{ ok: true, data: undefined as T, meta \};/);

const failureType = matchBlock(types, /export type UserDeleteMeFailureType =/);
for (const failure of [
  "auth_missing",
  "token_expired",
  "invalid_token",
  "invalid_token_type",
  "account_inactive",
  "workspace_membership_inactive",
  "token_revoked",
  "workspace_inactive",
  "workspace_token_revoked",
  "share_guest_session_invalid",
  "api_key_invalid_or_expired",
  "api_access_suspended",
  "share_guest_forbidden",
  "api_key_database_not_ready",
  "auth_database_not_ready",
  "interactive_access_token_required",
  "custom_avatar_cleanup_failed",
  "unknown",
]) {
  assert.ok(types.includes(`"${failure}"`), `delete failure type includes ${failure}`);
}
assert.match(failureType, /UserAccountAuthFailureType/);

const deleteMe = matchBlock(
  usersApi,
  /  deleteMe\(\n\s+interactiveAccessToken: string \| null \| undefined,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<void>> \{/
);
assert.match(deleteMe, /`\$\{USERS_BASE\}\/me`/);
assert.match(deleteMe, /method: "DELETE"/);
assert.match(deleteMe, /token: interactiveAccessToken/);
assert.match(deleteMe, /signal,/);
assert.match(deleteMe, /expectedStatuses: \[204\]/);
assert.doesNotMatch(deleteMe, /body:/);
assert.doesNotMatch(deleteMe, /auth: true/);

const classifier = matchBlock(
  usersApi,
  /  classifyDeleteMeFailure\(failure: ApiFailure\): UserDeleteMeFailureType \{/
);
assert.match(classifier, /classifyAccountAuthFailure\(failure\)/);
assert.match(classifier, /Interactive access token required for account deletion\./);
assert.match(classifier, /interactive_access_token_required/);
assert.match(classifier, /Custom avatar cleanup failed; account deletion was not completed\./);
assert.match(classifier, /custom_avatar_cleanup_failed/);
assert.match(classifier, /failure\.meta\.status === 403/);
assert.match(classifier, /failure\.meta\.status === 503/);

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
  "Invalid or expired share guest session.",
  "Invalid or expired API key.",
  "Account is not verified. API access is suspended.",
  "Share-link guests cannot perform account operations.",
  "Database not ready.",
]) {
  assert.ok(usersApi.includes(detail), `shared classifier handles ${detail}`);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  if (open === -1) {
    const semicolon = source.indexOf(";", start);
    assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
    return source.slice(start, semicolon + 1);
  }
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
