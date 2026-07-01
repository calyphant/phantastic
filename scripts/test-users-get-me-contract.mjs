import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const client = readFileSync("src/lib/api/client.ts", "utf8");
const index = readFileSync("src/lib/api/index.ts", "utf8");

assert.match(usersDoc, /### Base URL\n\n```\n\/api\/v1\/users\n```/);
assert.match(usersDoc, /#### GET \/me/);
assert.match(
  usersDoc,
  /Requires `Authorization: Bearer <access_token>` or a valid Calyphant API key/
);
assert.match(usersDoc, /Does not accept a request body, query parameters, or path parameters\./);
assert.match(usersDoc, /Response — `200 OK`/);

assert.match(client, /const API_VERSION_PREFIX = "\/api\/v1";/);
assert.match(
  client,
  /normalizeVersionedBaseUrl\(options\.baseUrl \?\? env\.PUBLIC_API_BASE_URL \?\? ""\)/
);
assert.match(client, /if \(trimmed\.endsWith\(API_VERSION_PREFIX\)\) return trimmed;/);
assert.match(client, /return `\$\{trimmed\}\$\{API_VERSION_PREFIX\}`;/);

const avatarSource = matchBlock(types, /export type UserAvatarSource =/);
assert.match(avatarSource, /"custom" \| "platform"/);
assert.match(types, /export type UserAvatar =/);
assert.match(types, /source: "custom";/);
assert.match(types, /platform_avatar_slug: null;/);
assert.match(types, /source: "platform";/);
assert.match(types, /platform_avatar_slug: string;/);
const profile = matchBlock(types, /export interface UserProfile \{/);
for (const field of [
  "id: string;",
  "email: string;",
  "full_name: string | null;",
  "avatar_url: string | null;",
  "avatar: UserAvatar | null;",
  "tier: string;",
  "is_verified: boolean;",
  "created_at: string;",
]) {
  assert.ok(profile.includes(field), `profile includes ${field}`);
}
assert.doesNotMatch(profile, /workspace|preferences|api_keys|roles|auth_version/);

const failureType = matchBlock(types, /export type UserGetMeFailureType =/);
assert.match(failureType, /UserAccountAuthFailureType/);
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
  "user_not_found",
  "api_key_database_not_ready",
  "auth_database_not_ready",
]) {
  assert.ok(types.includes(`"${failure}"`), `failure type includes ${failure}`);
}

const getMe = matchBlock(
  usersApi,
  /  getMe\(credential\?: string \| null, signal\?: AbortSignal\): Promise<ApiResult<UserProfile>> \{/
);
assert.match(getMe, /`\$\{USERS_BASE\}\/me`/);
assert.match(getMe, /method: "GET"/);
assert.match(getMe, /token: credential/);
assert.match(getMe, /auth: credential === undefined/);
assert.match(getMe, /signal,/);
assert.match(getMe, /expectedStatuses: \[200\]/);
assert.doesNotMatch(getMe, /body:/);

const classifier = matchBlock(
  usersApi,
  /  classifyGetMeFailure\(failure: ApiFailure\): UserGetMeFailureType \{/
);
assert.match(classifier, /classifyAccountAuthFailure\(failure\)/);
assert.match(classifier, /User not found\./);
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
assert.match(usersApi, /failure\.meta\.status === 500/);
assert.match(usersApi, /failure\.meta\.status === 503/);

assert.match(index, /import \{ UsersApi \} from "\.\/iam\/users";/);
assert.match(index, /users: UsersApi;/);
assert.match(index, /users: new UsersApi\(client\)/);
assert.match(index, /export \{ ApiClient, AuthApi, AiApi, BillingApi, BackupsApi, ConnectionApi, ExtensionApi, MigrationsApi, MonitoringApi, NotificationsApi, TeamsApi, UsersApi \};/);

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
