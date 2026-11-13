import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");

assert.match(usersDoc, /#### DELETE \/me\/avatar/);
assert.match(
  usersDoc,
  /Remove the active custom avatar and fall back to the user's selected platform avatar\./
);
assert.match(usersDoc, /Response — `200 OK`/);
assert.match(
  usersDoc,
  /Returns the same profile shape as `GET \/me` with `avatar\.source = "platform"`\./
);
for (const status of ["200", "401", "403", "404", "503"]) {
  assert.match(usersDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
assert.match(usersDoc, /Custom avatar storage cleanup fails/);

const failureType = matchBlock(types, /export type UserAvatarDeleteFailureType =/);
for (const failure of [
  "auth_missing",
  "auth_invalid",
  "share_guest_forbidden",
  "user_not_found",
  "custom_avatar_cleanup_failed",
  "unknown",
]) {
  assert.ok(failureType.includes(`"${failure}"`), `delete avatar failure type includes ${failure}`);
}
assert.doesNotMatch(failureType, /file_too_large|unsupported_media_type|invalid_image|validation/);

const deleteAvatar = matchBlock(
  usersApi,
  /  deleteAvatar\(credential\?: string \| null, signal\?: AbortSignal\): Promise<ApiResult<UserProfile>> \{/
);
assert.match(deleteAvatar, /`\$\{USERS_BASE\}\/me\/avatar`/);
assert.match(deleteAvatar, /method: "DELETE"/);
assert.match(deleteAvatar, /token: credential/);
assert.match(deleteAvatar, /auth: credential === undefined/);
assert.match(deleteAvatar, /signal,/);
assert.match(deleteAvatar, /expectedStatuses: \[200\]/);
assert.doesNotMatch(deleteAvatar, /body:/);

const classifier = matchBlock(
  usersApi,
  /  classifyAvatarDeleteFailure\(failure: ApiFailure\): UserAvatarDeleteFailureType \{/
);
assert.match(classifier, /Authorization header missing\./);
assert.match(classifier, /return "auth_missing"/);
assert.match(classifier, /failure\.meta\.status === 401/);
assert.match(classifier, /return "auth_invalid"/);
assert.match(classifier, /Share-link guests cannot perform account operations\./);
assert.match(classifier, /return "share_guest_forbidden"/);
assert.match(classifier, /User not found\./);
assert.match(classifier, /return "user_not_found"/);
assert.match(classifier, /failure\.meta\.status === 503/);
assert.match(classifier, /return "custom_avatar_cleanup_failed"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(classifier, /413|415|422|file_too_large|unsupported_media_type|invalid_image/);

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
