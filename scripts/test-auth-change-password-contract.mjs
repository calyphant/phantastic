import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const authDoc = readFileSync("src/docs/api/auth.md", "utf8");
const authApi = readFileSync("src/lib/api/iam/auth.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const profilePage = readFileSync("src/routes/(app)/settings/profile/+page.svelte", "utf8");
const cookies = readFileSync("src/lib/utils/auth-cookies.ts", "utf8");

assert.match(authDoc, /#### POST \/change-password `\[authenticated\]`/);
assert.match(authDoc, /Authorization: Bearer <access_token>/);
assert.match(authDoc, /Status: `200 OK`/);
assert.match(authDoc, /replace the stored access token and refresh token with the returned pair/);
assert.match(authDoc, /On `401 Invalid current password\.`/);
assert.match(authDoc, /On `400 New password must be different from the current password\.`/);

const changeRequest = matchBlock(types, /export interface AuthChangePasswordRequest \{/);
assert.match(changeRequest, /old_password: string;/);
assert.match(changeRequest, /new_password: string;/);
assert.match(types, /export type AuthChangePasswordFailureType =/);
assert.match(types, /"password_reused"/);
assert.match(types, /"invalid_current_password"/);
assert.match(types, /"auth_invalid"/);
assert.match(types, /"forbidden"/);

const changeMethod = matchBlock(
  authApi,
  /  changePassword\(\n\s+body: AuthChangePasswordRequest,\n\s+accessToken: string \| null \| undefined\n\s+\): Promise<ApiResult<AuthTokens>> \{/
);
assert.match(changeMethod, /validateChangePasswordInput\(body\)/);
assert.match(changeMethod, /statusFailure<AuthTokens>\(401, "Authentication required\."\)/);
assert.match(changeMethod, /`\$\{AUTH_BASE\}\/change-password`/);
assert.match(changeMethod, /method: "POST"/);
assert.match(changeMethod, /body,/);
assert.match(changeMethod, /token: accessToken/);
assert.match(changeMethod, /expectedStatuses: \[200\]/);

const changeValidation = matchBlock(
  authApi,
  /  validateChangePasswordInput\(body: AuthChangePasswordRequest\): ValidationResult \{/
);
assert.match(changeValidation, /old_password must be 8–128 characters/);
assert.match(changeValidation, /new_password must be 8–128 characters/);
assert.match(changeValidation, /new_password must be different from old_password/);
assert.match(authApi, /PASSWORD_MIN_LENGTH = 8/);
assert.match(authApi, /PASSWORD_MAX_LENGTH = 128/);

const changeClassifier = matchBlock(
  authApi,
  /  classifyChangePasswordFailure\(failure: ApiFailure\): AuthChangePasswordFailureType \{/
);
assert.match(changeClassifier, /status === 422/);
assert.match(changeClassifier, /status === 400/);
assert.match(
  changeClassifier,
  /status === 401 && detailLower\(failure\)\.includes\("current password"\)/
);
assert.match(changeClassifier, /status === 401\) return "auth_invalid"/);
assert.match(changeClassifier, /status === 403/);
assert.match(changeClassifier, /status === 429/);
assert.match(changeClassifier, /status === 503/);

assert.match(cookies, /export function readAccessToken\(\): string \| null/);
assert.match(cookies, /return readAuthCookie\(ACCESS_COOKIE\)/);

assert.match(
  profilePage,
  /import \{ clearAuthTokens, persistAuthTokens, readAccessToken \} from "\$lib\/utils\/auth-cookies"/
);
assert.match(
  profilePage,
  /validateChangePasswordInput\(\{\n\s+old_password: currentPwd,\n\s+new_password: newPwd/
);
assert.match(
  profilePage,
  /changePassword\(\n\s+\{ old_password: currentPwd, new_password: newPwd \},\n\s+readAccessToken\(\)/
);
assert.match(
  profilePage,
  /import PasswordInput from "\$lib\/components\/ui\/PasswordInput\.svelte"/
);
assert.match(
  profilePage,
  /import PasswordGenerator from "\$lib\/components\/ui\/PasswordGenerator\.svelte"/
);
assert.match(profilePage, /<PasswordInput\n\s+bind:value=\{currentPwd\}/);
assert.match(profilePage, /<PasswordInput\n\s+bind:value=\{newPwd\}/);
assert.match(profilePage, /<PasswordInput\n\s+bind:value=\{confirmPwd\}/);
assert.match(profilePage, /showStrength/);
assert.match(profilePage, /<PasswordGenerator onapply=\{applyGeneratedPassword\}/);
assert.match(profilePage, /function applyGeneratedPassword\(password: string\)/);
assert.match(profilePage, /if \(changingPassword\) return/);
assert.match(profilePage, /classifyChangePasswordFailure\(result\)/);
assert.match(profilePage, /failureType === "invalid_current_password"/);
assert.match(profilePage, /failureType === "password_reused"/);
assert.match(profilePage, /failureType === "auth_invalid"/);
assert.match(profilePage, /failureType === "forbidden"/);
assert.match(profilePage, /persistAuthTokens\(result\.data\)/);
assert.match(profilePage, /Password changed\. We replaced your stored tokens/);
assert.match(profilePage, /security email may arrive shortly/);
assert.doesNotMatch(profilePage, /forgot password<\/a\s*>\s*flow/);
assert.doesNotMatch(profilePage, /id="current-pwd"\n\s+type="password"/);
assert.doesNotMatch(profilePage, /id="new-pwd"\n\s+type="password"/);
assert.doesNotMatch(profilePage, /id="confirm-pwd"\n\s+type="password"/);

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `Missing opening brace for: ${startPattern}`);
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
