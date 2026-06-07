import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const client = readFileSync("src/lib/api/client.ts", "utf8");

assert.match(usersDoc, /#### PATCH \/me/);
assert.match(usersDoc, /Accepts only `full_name` and `platform_avatar_slug`/);
assert.match(usersDoc, /Rejects `\{\}` because an empty patch has no profile command\./);
assert.match(usersDoc, /Rejects `null` for both supported fields\./);
assert.match(usersDoc, /At least one supported field must be present\./);
assert.match(usersDoc, /Do not send `avatar_url`; it is backend-owned output\./);
assert.match(usersDoc, /Response — `200 OK`/);
assert.match(usersDoc, /Returns the same profile shape as `GET \/me`/);
assert.match(
  usersDoc,
  /`422` \| The body is empty, contains unknown fields such as `avatar_url`, contains `null`/
);

assert.match(
  client,
  /if \(shouldSerializeAsJson\(options\.body\) && !headers\.has\("Content-Type"\)\)/
);
assert.match(client, /headers\.set\("Content-Type", "application\/json"\)/);

assert.match(types, /export type UserPatchMeRequest =/);
assert.match(types, /full_name: string;/);
assert.match(types, /platform_avatar_slug: string;/);
assert.match(types, /platform_avatar_slug\?: string;/);
assert.match(types, /full_name\?: string;/);
const requestStart = types.indexOf("export type UserPatchMeRequest =");
const requestEnd = types.indexOf("export interface UserPlatformAvatarOption", requestStart);
const request = types.slice(requestStart, requestEnd);
assert.doesNotMatch(request, /avatar_url/);
assert.doesNotMatch(request, /null/);

const failureType = matchBlock(types, /export type UserPatchMeFailureType =/);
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
  "api_key_database_not_ready",
  "auth_database_not_ready",
  "user_not_found",
  "validation",
  "unknown",
]) {
  assert.ok(types.includes(`"${failure}"`), `patch failure type includes ${failure}`);
}

const patchMe = matchBlock(
  usersApi,
  /  patchMe\(\n\s+body: UserPatchMeRequest,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<UserProfile>> \{/
);
assert.match(patchMe, /compactPatchMeRequest\(body\)/);
assert.match(patchMe, /validatePatchMeInput\(requestBody\)/);
assert.match(patchMe, /validationFailure<UserProfile>\(validation\.errors\)/);
assert.match(patchMe, /`\$\{USERS_BASE\}\/me`/);
assert.match(patchMe, /method: "PATCH"/);
assert.match(patchMe, /body: requestBody/);
assert.match(patchMe, /token: credential/);
assert.match(patchMe, /auth: credential === undefined/);
assert.match(patchMe, /signal,/);
assert.match(patchMe, /expectedStatuses: \[200\]/);

const compactPatch = matchBlock(
  usersApi,
  /function compactPatchMeRequest\(body: UserPatchMeRequest\): UserPatchMeRequest \{/
);
assert.match(compactPatch, /Object\.entries\(body\)/);
assert.match(compactPatch, /value !== undefined/);

const validator = matchBlock(
  usersApi,
  /function validatePatchMeInput\(body: UserPatchMeRequest\): ValidationResult \{/
);
assert.match(validator, /new Set\(\["full_name", "platform_avatar_slug"\]\)/);
assert.match(validator, /at least one profile field is required/);
assert.match(validator, /full_name cannot be null/);
assert.match(validator, /full_name must be at least 1 character/);
assert.match(validator, /full_name must be at most 120 characters/);
assert.match(validator, /platform_avatar_slug cannot be null/);
assert.match(validator, /platform_avatar_slug must be at least 1 character/);
assert.match(validator, /platform_avatar_slug must be at most 80 characters/);
assert.match(validator, /PLATFORM_AVATAR_SLUG_PATTERN\.test\(platformAvatarSlug\)/);
assert.match(validator, /is not supported/);
assert.ok(usersApi.includes("const PLATFORM_AVATAR_SLUG_PATTERN = /^[a-z0-9-]+$/;"));

const classifier = matchBlock(
  usersApi,
  /  classifyPatchMeFailure\(failure: ApiFailure\): UserPatchMeFailureType \{/
);
assert.match(classifier, /classifyAccountAuthFailure\(failure\)/);
assert.match(classifier, /User not found\./);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);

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
