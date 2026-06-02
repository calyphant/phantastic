import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/auth.md");
const authApi = read("src/lib/api/iam/auth.ts");
const types = read("src/lib/api/types.ts");
const forgotPage = read("src/routes/(auth)/forgot-password/+page.svelte");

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

assertIncludes(docs, "#### POST /forgot-password `[public]`", "docs route heading");
assertIncludes(docs, "Public. Do not send an `Authorization` header", "docs public auth rule");
assertIncludes(docs, "`email`", "docs email field");
assertIncludes(docs, "Valid email address, max 255 chars", "docs email constraint");
assertIncludes(docs, "Status: `204 No Content`", "docs no-content response");
assertIncludes(
  docs,
  "If an account exists, password reset instructions have been sent.",
  "docs generic success copy"
);
assertIncludes(docs, "Do not reveal whether the email exists.", "docs privacy behavior");
assertIncludes(
  docs,
  "Do not navigate the user into the app or change authentication state.",
  "docs auth-state behavior"
);
assertIncludes(
  docs,
  "Start a cooldown before allowing another password-reset request",
  "docs cooldown behavior"
);
assertIncludes(docs, "use the newest password-reset email", "docs newest email behavior");
for (const status of [
  "204 No Content",
  "422 Unprocessable Entity",
  "429 Too Many Requests",
  "503 Service Unavailable",
]) {
  assertIncludes(docs, `\`${status}\``, `docs status ${status}`);
}

assertMatches(
  types,
  /export interface AuthForgotPasswordRequest \{\s+email: string;\s+\}/,
  "forgot request type exact fields"
);
assertMatches(types, /export type AuthForgotPasswordFailureType =/, "forgot failure union exists");
for (const failureType of ["validation", "rate_limited", "temporarily_unavailable", "unknown"]) {
  assertIncludes(types, `"${failureType}"`, `forgot failure type ${failureType}`);
}

const forgotMethod = matchBlock(
  authApi,
  /  forgotPassword\(emailOrBody: string \| AuthForgotPasswordRequest\): Promise<ApiResult<void>> \{/,
  "forgotPassword method"
);
assertIncludes(forgotMethod, "validateForgotPasswordInput(body)", "forgot validates body first");
assertIncludes(forgotMethod, "`${AUTH_BASE}/forgot-password`", "forgot route");
assertIncludes(forgotMethod, 'method: "POST"', "forgot method");
assertIncludes(forgotMethod, "body,", "forgot body forwarded");
assertIncludes(forgotMethod, "expectedStatuses: [204]", "forgot expected status");
assert.doesNotMatch(forgotMethod, /token:/, "forgot must not send Authorization token");
assert.doesNotMatch(forgotMethod, /auth:\s*true/, "forgot must remain public");

const validator = matchBlock(
  authApi,
  /  validateForgotPasswordInput\(body: AuthForgotPasswordRequest\): ValidationResult \{/,
  "forgot validator"
);
assertIncludes(validator, "validateEmail(body.email)", "validator checks email");
assertIncludes(authApi, "const EMAIL_MAX_LENGTH = 255;", "email max constant");
assertIncludes(authApi, "email must be at most 255 characters", "email max validation message");

const classifier = matchBlock(
  authApi,
  /  classifyForgotPasswordFailure\(failure: ApiFailure\): AuthForgotPasswordFailureType \{/,
  "forgot classifier"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 422) return "validation";',
  "classifier 422"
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
  /status === (400|401|403|404|409)/,
  "classifier must not invent undocumented statuses"
);

assertIncludes(forgotPage, "const api = createCalyphantApi();", "page uses API factory defaults");
assertIncludes(forgotPage, "FORGOT_PASSWORD_COOLDOWN_SECONDS", "page defines cooldown");
assertIncludes(forgotPage, "onDestroy(clearCooldown)", "page cleans up cooldown timer");
assertIncludes(
  forgotPage,
  "validateForgotPasswordInput({ email: normalizedEmail })",
  "page validates email"
);
assertIncludes(
  forgotPage,
  "api.iam.auth.forgotPassword({ email: normalizedEmail })",
  "page calls forgot API"
);
assertIncludes(forgotPage, "classifyForgotPasswordFailure(result)", "page classifies failures");
assertIncludes(forgotPage, 'failureType === "rate_limited"', "page handles rate limit");
assertIncludes(forgotPage, 'failureType === "temporarily_unavailable"', "page handles unavailable");
assertIncludes(forgotPage, "If an account exists", "page generic success copy");
assertIncludes(
  forgotPage,
  "This page never confirms whether an account exists.",
  "page no-enumeration copy"
);
assertIncludes(
  forgotPage,
  "Older reset links may stop working after a newer request.",
  "page newest email copy"
);
assertIncludes(
  forgotPage,
  "cooldownRemaining > 0",
  "page blocks duplicate requests during cooldown"
);
assert.doesNotMatch(
  forgotPage,
  /persistAuthTokens|readAccessToken|readRefreshToken|clearAuthTokens|goto\(/,
  "forgot page must not change auth state or navigate into app"
);

console.log("Auth forgot-password contract is aligned.");
