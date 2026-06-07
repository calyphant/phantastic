import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const usersDoc = readFileSync("src/docs/api/users.md", "utf8");
const usersApi = readFileSync("src/lib/api/iam/users.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const client = readFileSync("src/lib/api/client.ts", "utf8");

assert.match(usersDoc, /#### POST \/me\/avatar/);
assert.match(usersDoc, /Body: `multipart\/form-data`/);
assert.match(usersDoc, /`file` \| file \| Yes \| JPEG, PNG, or WebP; max 5MB before processing/);
assert.match(usersDoc, /Send only the `file` form field\./);
assert.match(
  usersDoc,
  /Returns the same profile shape as `GET \/me` with `avatar\.source = "custom"`/
);
for (const status of ["200", "401", "403", "404", "413", "415", "422", "503"]) {
  assert.match(usersDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}

assert.match(client, /serializeRequestBody\(options\.body\)/);
assert.match(client, /shouldSerializeAsJson\(options\.body\)/);
assert.match(client, /body instanceof FormData/);
assert.match(client, /return JSON\.stringify\(body\)/);
assert.match(client, /headers\.set\("Content-Type", "application\/json"\)/);

const request = matchBlock(types, /export interface UserAvatarUploadRequest \{/);
assert.match(request, /file: File;/);
const failureType = matchBlock(types, /export type UserAvatarUploadFailureType =/);
for (const failure of [
  "auth_missing",
  "auth_invalid",
  "share_guest_forbidden",
  "user_not_found",
  "file_too_large",
  "unsupported_media_type",
  "invalid_image",
  "avatar_service_unavailable",
  "validation",
  "unknown",
]) {
  assert.ok(failureType.includes(`"${failure}"`), `upload failure type includes ${failure}`);
}

const uploadAvatar = matchBlock(
  usersApi,
  /  uploadAvatar\(\n\s+body: UserAvatarUploadRequest,\n\s+credential\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<UserProfile>> \{/
);
assert.match(uploadAvatar, /validateAvatarUploadInput\(body\)/);
assert.match(uploadAvatar, /validationFailure<UserProfile>\(validation\.errors\)/);
assert.match(uploadAvatar, /const formData = new FormData\(\)/);
assert.match(uploadAvatar, /formData\.append\("file", body\.file\)/);
assert.match(uploadAvatar, /`\$\{USERS_BASE\}\/me\/avatar`/);
assert.match(uploadAvatar, /method: "POST"/);
assert.match(uploadAvatar, /body: formData/);
assert.match(uploadAvatar, /token: credential/);
assert.match(uploadAvatar, /auth: credential === undefined/);
assert.match(uploadAvatar, /signal,/);
assert.match(uploadAvatar, /expectedStatuses: \[200\]/);
assert.doesNotMatch(uploadAvatar, /avatar_url/);

const classifier = matchBlock(
  usersApi,
  /  classifyAvatarUploadFailure\(failure: ApiFailure\): UserAvatarUploadFailureType \{/
);
assert.match(classifier, /Authorization header missing\./);
assert.match(classifier, /return "auth_missing"/);
assert.match(classifier, /failure\.meta\.status === 401/);
assert.match(classifier, /return "auth_invalid"/);
assert.match(classifier, /Share-link guests cannot perform account operations\./);
assert.match(classifier, /return "share_guest_forbidden"/);
assert.match(classifier, /User not found\./);
assert.match(classifier, /return "user_not_found"/);
assert.match(classifier, /failure\.meta\.status === 413/);
assert.match(classifier, /return "file_too_large"/);
assert.match(classifier, /failure\.meta\.status === 415/);
assert.match(classifier, /return "unsupported_media_type"/);
assert.match(classifier, /failure\.meta\.status === 422 && detail === null/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "invalid_image"/);
assert.match(classifier, /failure\.meta\.status === 503/);
assert.match(classifier, /return "avatar_service_unavailable"/);

const validator = matchBlock(
  usersApi,
  /function validateAvatarUploadInput\(body: UserAvatarUploadRequest\): ValidationResult \{/
);
assert.match(validator, /file instanceof File/);
assert.match(validator, /file cannot be empty/);
assert.match(validator, /file must be at most 5MB/);
assert.match(validator, /AVATAR_UPLOAD_CONTENT_TYPES\.has\(file\.type\)/);
assert.match(usersApi, /const AVATAR_UPLOAD_MAX_BYTES = 5 \* 1024 \* 1024;/);
assert.match(usersApi, /new Set\(\["image\/jpeg", "image\/png", "image\/webp"\]\)/);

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
