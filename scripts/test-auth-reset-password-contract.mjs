import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/auth.md");
const authApi = read("src/lib/api/iam/auth.ts");
const types = read("src/lib/api/types.ts");
const resetPage = read("src/routes/(auth)/reset-password/+page.svelte");
const cookies = read("src/lib/utils/auth-cookies.ts");

function assertIncludes(haystack, needle, label) {
  assert.ok(haystack.includes(needle), `${label}: expected to include ${needle}`);
}

function assertMatches(haystack, pattern, label) {
  assert.match(haystack, pattern, label);
}

function matchBlock(source, startPattern, label) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `${label}: start pattern not found`);
  const open = source.indexOf("{", start);
  assert.notEqual(open, -1, `${label}: opening brace not found`);

  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }

  throw new Error(`${label}: closing brace not found`);
}

assertIncludes(docs, "#### POST /reset-password `[public]`", "docs route heading");
assertIncludes(docs, "Public. Do not send an `Authorization` header", "docs public auth rule");
assertIncludes(docs, "`token`", "docs token field");
assertIncludes(docs, "1–128 chars", "docs token length");
assertIncludes(docs, "only `A-Z`, `a-z`, `0-9`, `_`, `-`", "docs token charset");
assertIncludes(docs, "`new_password`", "docs password field");
assertIncludes(docs, "8–128 chars", "docs password length");
assertIncludes(docs, "Status: `204 No Content`", "docs no-content response");
assertIncludes(
  docs,
  "On `204`, show a success state and send the user to login.",
  "docs success behavior"
);
assertIncludes(
  docs,
  "Do not try to authenticate the user automatically",
  "docs no auto-auth behavior"
);
assertIncludes(
  docs,
  "Do not reuse the reset token after `204`; it has been consumed.",
  "docs token consumed behavior"
);
assertIncludes(
  docs,
  "use the newest email or start password reset again",
  "docs newest email behavior"
);
for (const status of [
  "204 No Content",
  "400 Bad Request",
  "404 Not Found",
  "422 Unprocessable Entity",
  "429 Too Many Requests",
  "503 Service Unavailable",
]) {
  assertIncludes(docs, `\`${status}\``, `docs status ${status}`);
}

assertMatches(
  types,
  /export interface AuthResetPasswordRequest \{\s+token: string;\s+new_password: string;\s+\}/,
  "reset request type exact fields"
);
assertMatches(types, /export type AuthResetPasswordFailureType =/, "reset failure union exists");
for (const failureType of [
  "validation",
  "token_invalid_or_expired",
  "user_not_found",
  "rate_limited",
  "temporarily_unavailable",
  "unknown",
]) {
  assertIncludes(types, `"${failureType}"`, `reset failure type ${failureType}`);
}

const resetMethod = matchBlock(
  authApi,
  /  resetPassword\(body: AuthResetPasswordRequest\): Promise<ApiResult<void>> \{/,
  "resetPassword method"
);
assertIncludes(resetMethod, "validateResetPasswordInput(body)", "reset validates body first");
assertIncludes(resetMethod, "`${AUTH_BASE}/reset-password`", "reset route");
assertIncludes(resetMethod, 'method: "POST"', "reset method");
assertIncludes(resetMethod, "body,", "reset body forwarded");
assertIncludes(resetMethod, "expectedStatuses: [204]", "reset expected status");
assert.doesNotMatch(resetMethod, /token: accessToken/, "reset must not send Authorization token");
assert.doesNotMatch(resetMethod, /auth:\s*true/, "reset must remain public");

const validator = matchBlock(
  authApi,
  /  validateResetPasswordInput\(body: AuthResetPasswordRequest\): ValidationResult \{/,
  "reset validator"
);
assertIncludes(validator, "validateOpaqueToken(body.token)", "validator checks token");
assertIncludes(validator, "validatePassword(body.new_password)", "validator checks new password");
assertIncludes(authApi, "const OPAQUE_TOKEN_MAX_LENGTH = 128;", "token max constant");
assertIncludes(
  authApi,
  "const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/;",
  "token charset constant"
);
assertIncludes(authApi, "const PASSWORD_MIN_LENGTH = 8;", "password min constant");
assertIncludes(authApi, "const PASSWORD_MAX_LENGTH = 128;", "password max constant");

const classifier = matchBlock(
  authApi,
  /  classifyResetPasswordFailure\(failure: ApiFailure\): AuthResetPasswordFailureType \{/,
  "reset classifier"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 422) return "validation";',
  "classifier 422"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 400) return "token_invalid_or_expired";',
  "classifier 400"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 404) return "user_not_found";',
  "classifier 404"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 429) return "rate_limited";',
  "classifier 429"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 503) return "temporarily_unavailable";',
  "classifier 503"
);
assert.doesNotMatch(
  classifier,
  /status === (401|403|409)/,
  "classifier must not invent undocumented statuses"
);

assertIncludes(resetPage, "const api = createCalyphantApi();", "page uses API factory defaults");
assertIncludes(
  resetPage,
  'const token = $derived($page.url.searchParams.get("token") ?? "");',
  "page reads token exactly from query"
);
assertIncludes(
  resetPage,
  "validateResetPasswordInput",
  "page validates token/password before submit"
);
assertIncludes(resetPage, "api.iam.auth.resetPassword(payload)", "page calls reset API");
assertIncludes(resetPage, "classifyResetPasswordFailure(result)", "page classifies failures");
assertIncludes(resetPage, "clearAuthTokens();", "page clears old auth tokens on success");
assertIncludes(resetPage, 'goto("/login?reset=1")', "page redirects to login after success");
assertIncludes(resetPage, "onDestroy(clearRedirectTimer)", "page cleans redirect timer");
assertIncludes(
  resetPage,
  "newest password-reset email",
  "page guides stale-token users to newest email"
);
assertIncludes(
  resetPage,
  'failureType === "token_invalid_or_expired"',
  "page handles invalid token"
);
assertIncludes(
  resetPage,
  'failureType === "user_not_found"',
  "page handles consumed-token missing-user case"
);
assertIncludes(resetPage, 'failureType === "rate_limited"', "page handles rate limit");
assertIncludes(resetPage, 'failureType === "temporarily_unavailable"', "page handles unavailable");
assertIncludes(resetPage, "Password must be 8–128 characters.", "page enforces password bounds");
assert.doesNotMatch(
  resetPage,
  /persistAuthTokens\(/,
  "reset page must not authenticate automatically"
);
assertIncludes(
  cookies,
  "export function clearAuthTokens(): void",
  "cookie utility can clear invalidated tokens"
);

console.log("Auth reset-password contract is aligned.");
