import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

assert.match(usersDoc, /#### GET \/avatar-options/);
assert.match(usersDoc, /List active platform-owned illustration avatars/);
assert.match(usersDoc, /Response — `200 OK`/);
assert.match(
  usersDoc,
  /`avatars\[\]\.slug` \| string \| Stable ID to send as `platform_avatar_slug` in `PATCH \/me`\./
);
assert.match(usersDoc, /`avatars\[\]\.display_name` \| string \| UI label for the avatar choice\./);
assert.match(usersDoc, /`avatars\[\]\.avatar_url` \| string \| Backend-owned display URL/);
assert.match(usersDoc, /`401` \| The authorization header is missing or invalid\./);
assert.match(
  usersDoc,
  /`403` \| A share-link guest session tries to list account avatar options\./
);

const option = matchBlock(types, /export interface UserPlatformAvatarOption \{/);
assert.match(option, /slug: string;/);
assert.match(option, /display_name: string;/);
assert.match(option, /avatar_url: string;/);

const response = matchBlock(types, /export interface UserAvatarOptionsResponse \{/);
assert.match(response, /avatars: UserPlatformAvatarOption\[\];/);

const failureTypeStart = types.indexOf("export type UserAvatarOptionsFailureType =");
const failureTypeEnd = types.indexOf("export type UserAvatarUploadFailureType", failureTypeStart);
const failureType = types.slice(failureTypeStart, failureTypeEnd);
assert.notEqual(failureTypeStart, -1, "Missing avatar options failure type");
assert.notEqual(failureTypeEnd, -1, "Missing avatar upload failure type after options type");
for (const failure of ["auth_missing", "auth_invalid", "share_guest_forbidden", "unknown"]) {
  assert.ok(
    failureType.includes(`"${failure}"`),
    `avatar options failure type includes ${failure}`
  );
}
assert.doesNotMatch(failureType, /user_not_found|validation|api_key_database_not_ready/);

const getAvatarOptions = matchBlock(
  usersApi,
  /  getAvatarOptions\(\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<UserAvatarOptionsResponse>> \{/
);
assert.match(getAvatarOptions, /`\$\{USERS_BASE\}\/avatar-options`/);
assert.match(getAvatarOptions, /method: "GET"/);
assert.match(getAvatarOptions, /token: credential/);
assert.match(getAvatarOptions, /auth: credential === undefined/);
assert.match(getAvatarOptions, /signal,/);
assert.match(getAvatarOptions, /expectedStatuses: \[200\]/);
assert.doesNotMatch(getAvatarOptions, /body:/);

const classifier = matchBlock(
  usersApi,
  /  classifyAvatarOptionsFailure\(failure: ApiFailure\): UserAvatarOptionsFailureType \{/
);
assert.match(classifier, /Authorization header missing\./);
assert.match(classifier, /return "auth_missing"/);
assert.match(classifier, /failure\.meta\.status === 401/);
assert.match(classifier, /return "auth_invalid"/);
assert.match(classifier, /Share-link guests cannot perform account operations\./);
assert.match(classifier, /return "share_guest_forbidden"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(classifier, /classifyAccountAuthFailure/);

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
