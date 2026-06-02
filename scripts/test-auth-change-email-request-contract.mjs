import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/auth.md");
const authApi = read("src/lib/api/iam/auth.ts");
const types = read("src/lib/api/types.ts");
const profilePage = read("src/routes/(app)/settings/profile/+page.svelte");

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

assertIncludes(docs, "#### POST /change-email/request `[authenticated]`", "docs route heading");
assertIncludes(docs, "Authorization: Bearer <access_token>", "docs bearer token");
assertIncludes(docs, "`current_password`", "docs current_password field");
assertIncludes(docs, "`new_email`", "docs new_email field");
assertIncludes(docs, "Valid email address, max 255 chars", "docs new_email constraint");
assertIncludes(docs, "8–128 chars", "docs password constraint");
assertIncludes(docs, "Status: `202 Accepted`", "docs accepted response");
assertIncludes(
  docs,
  '"message": "If that email can be used, a confirmation link has been sent."',
  "docs generic response body"
);
assertIncludes(
  docs,
  "The response is intentionally generic for usable, already-used, or unchanged email addresses after password proof.",
  "docs generic privacy guarantee"
);
assertIncludes(
  docs,
  "Do not change the displayed account email until `POST /change-email/confirm` succeeds.",
  "docs no displayed email mutation before confirm"
);
assertIncludes(
  docs,
  "This route does not return a stable application-level `code` field yet.",
  "docs no stable code enum"
);
for (const status of [
  "202 Accepted",
  "401 Unauthorized",
  "403 Forbidden",
  "422 Unprocessable Entity",
  "429 Too Many Requests",
  "503 Service Unavailable",
]) {
  assertIncludes(docs, `\`${status}\``, `docs status ${status}`);
}

assertMatches(
  types,
  /export interface AuthChangeEmailRequest \{\s+current_password: string;\s+new_email: string;\s+\}/,
  "request type exact fields"
);
assertMatches(
  types,
  /export interface AuthChangeEmailResponse \{\s+message: string;\s+\}/,
  "response type exact fields"
);
assertMatches(types, /export type AuthChangeEmailRequestFailureType =/, "failure union exists");
for (const failureType of [
  "validation",
  "invalid_current_password",
  "auth_invalid",
  "forbidden",
  "rate_limited",
  "temporarily_unavailable",
  "unknown",
]) {
  assertIncludes(types, `"${failureType}"`, `failure type ${failureType}`);
}

const requestMethod = matchBlock(
  authApi,
  /  requestEmailChange\(\n\s+body: AuthChangeEmailRequest,\n\s+accessToken: string \| null \| undefined\n\s+\): Promise<ApiResult<AuthChangeEmailResponse>> \{/,
  "requestEmailChange method"
);
assertIncludes(
  requestMethod,
  "this.validateChangeEmailRequestInput(body)",
  "request validates body first"
);
assertIncludes(
  requestMethod,
  'statusFailure<AuthChangeEmailResponse>(401, "Authentication required.")',
  "request rejects missing token"
);
assertIncludes(requestMethod, "`${AUTH_BASE}/change-email/request`", "request route");
assertIncludes(requestMethod, 'method: "POST"', "request method");
assertIncludes(requestMethod, "body,", "request body forwarded");
assertIncludes(requestMethod, "token: accessToken", "request bearer token");
assertIncludes(requestMethod, "expectedStatuses: [202]", "request expected status");

const validator = matchBlock(
  authApi,
  /  validateChangeEmailRequestInput\(body: AuthChangeEmailRequest\): ValidationResult \{/,
  "change-email request validator"
);
assertIncludes(validator, "validateEmail(body.new_email)", "validator validates new email");
assertIncludes(
  validator,
  "current_password must be 8–128 characters",
  "validator validates password length"
);
assertIncludes(authApi, "const EMAIL_MAX_LENGTH = 255;", "email max constant");
assertIncludes(authApi, "const PASSWORD_MIN_LENGTH = 8;", "password min constant");
assertIncludes(authApi, "const PASSWORD_MAX_LENGTH = 128;", "password max constant");

const classifier = matchBlock(
  authApi,
  /  classifyChangeEmailRequestFailure\(failure: ApiFailure\): AuthChangeEmailRequestFailureType \{/,
  "change-email request classifier"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 422) return "validation";',
  "classifier 422"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 401 && detailLower(failure).includes("password")) {',
  "classifier wrong password detail"
);
assertIncludes(classifier, 'return "invalid_current_password";', "classifier invalid password");
assertIncludes(
  classifier,
  'if (failure.meta.status === 401) return "auth_invalid";',
  "classifier 401 auth"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 403) return "forbidden";',
  "classifier 403"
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
  /status === (400|409)/,
  "classifier must not invent undocumented statuses"
);

assertIncludes(
  profilePage,
  "const api = createCalyphantApi();",
  "profile uses environment-aware API factory"
);
assertIncludes(profilePage, "readAccessToken()", "profile passes bearer token");
assertIncludes(profilePage, "validateChangeEmailRequestInput", "profile validates before submit");
assertIncludes(
  profilePage,
  "api.iam.auth.requestEmailChange",
  "profile calls change-email request API"
);
assertIncludes(profilePage, "classifyChangeEmailRequestFailure", "profile classifies failures");
for (const failureType of [
  "invalid_current_password",
  "auth_invalid",
  "forbidden",
  "rate_limited",
  "temporarily_unavailable",
]) {
  assertIncludes(profilePage, `failureType === "${failureType}"`, `profile handles ${failureType}`);
}
assertIncludes(profilePage, "emailChangeRequested = true;", "profile records accepted request");
assertIncludes(
  profilePage,
  "Check the new inbox for a confirmation link",
  "profile generic success copy"
);
assertIncludes(
  profilePage,
  "keep showing your current email",
  "profile preserves displayed current email"
);
assertIncludes(
  profilePage,
  "does not reveal whether another account owns",
  "profile no enumeration copy"
);

const profileRequest = matchBlock(
  profilePage,
  /  async function requestEmailChange\(\) \{/,
  "profile requestEmailChange handler"
);
assert.doesNotMatch(
  profileRequest,
  /persistAuthTokens\(/,
  "email request must not replace auth tokens"
);
assert.doesNotMatch(
  profileRequest,
  /user\.email\s*=/,
  "email request must not mutate displayed account email"
);

console.log("Auth change-email request contract is aligned.");
