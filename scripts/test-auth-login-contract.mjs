import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const authDoc = readFileSync("src/docs/api/auth.md", "utf8");
const authApi = readFileSync("src/lib/api/iam/auth.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const loginPage = readFileSync("src/routes/(auth)/login/+page.svelte", "utf8");

assert.match(authDoc, /#### POST \/login `\[public\]`/);
assert.match(authDoc, /Status: `200 OK`/);
assert.match(authDoc, /Do not send an `Authorization` header for this route\./);
assert.match(authDoc, /Do not assume a workspace is selected after login\./);
assert.match(authDoc, /On `403` with `requires_verification: true`/);
assert.match(authDoc, /On `429`, slow down or temporarily disable login submission/);

const loginRequest = matchBlock(types, /export interface AuthLoginRequest \{/);
assert.match(loginRequest, /email: string;/);
assert.match(loginRequest, /password: string;/);
assert.match(types, /export interface AuthTokens \{/);
assert.match(types, /export type AuthLoginFailureType =/);
assert.match(types, /"invalid_credentials"/);
assert.match(types, /"requires_verification"/);
assert.match(types, /"account_inactive"/);
assert.match(types, /"account_blocked"/);

const loginMethod = matchBlock(
  authApi,
  /  login\(body: AuthLoginRequest\): Promise<ApiResult<AuthTokens>> \{/
);
assert.match(loginMethod, /validateLoginInput\(body\)/);
assert.match(loginMethod, /`\$\{AUTH_BASE\}\/login`/);
assert.match(loginMethod, /method: "POST"/);
assert.match(loginMethod, /body,/);
assert.match(loginMethod, /expectedStatuses: \[200\]/);
assert.doesNotMatch(loginMethod, /\n\s+token:/);
assert.doesNotMatch(loginMethod, /auth: true/);

const loginValidation = matchBlock(
  authApi,
  /  validateLoginInput\(body: AuthLoginRequest\): ValidationResult \{/
);
assert.match(loginValidation, /validateEmail\(body\.email\)/);
assert.match(loginValidation, /validatePassword\(body\.password\)/);
assert.match(authApi, /EMAIL_MAX_LENGTH = 255/);
assert.match(authApi, /PASSWORD_MIN_LENGTH = 8/);
assert.match(authApi, /PASSWORD_MAX_LENGTH = 128/);

const loginClassifier = matchBlock(
  authApi,
  /  classifyLoginFailure\(failure: ApiFailure\): AuthLoginFailureType \{/
);
assert.match(loginClassifier, /status === 422/);
assert.match(loginClassifier, /status === 401/);
assert.match(loginClassifier, /isRequiresVerificationFailure\(failure\)/);
assert.match(loginClassifier, /status === 403 && detailLower\(failure\)\.includes\("inactive"\)/);
assert.match(loginClassifier, /status === 403\) return "account_blocked"/);
assert.match(loginClassifier, /status === 429/);
assert.match(loginClassifier, /status === 503/);
assert.doesNotMatch(loginClassifier, /409/);

assert.match(loginPage, /const api = createCalyphantApi\(\);/);
assert.match(loginPage, /LOGIN_COOLDOWN_SECONDS = 60/);
assert.match(loginPage, /sanitizeRedirect\(\$page\.url\.searchParams\.get\("redirect"\)\)/);
assert.match(loginPage, /if \(!target\) return "\/workspaces"/);
assert.match(loginPage, /validateLoginInput\(\{ email: normalizedEmail, password \}\)/);
assert.match(loginPage, /login\(\{ email: normalizedEmail, password \}\)/);
assert.match(loginPage, /classifyLoginFailure\(result\)/);
assert.match(loginPage, /failureType === "requires_verification"/);
assert.match(
  loginPage,
  /requires_verification=1&email=\$\{encodeURIComponent\(normalizedEmail\)\}/
);
assert.match(loginPage, /failureType === "rate_limited"/);
assert.match(loginPage, /startCooldown\(\)/);
assert.match(loginPage, /role="timer"/);
assert.match(loginPage, /failureType === "account_inactive"/);
assert.match(loginPage, /failureType === "account_blocked"/);
assert.match(loginPage, /let rememberMe = \$state\(true\)/);
assert.match(loginPage, /bind:checked=\{rememberMe\}/);
assert.match(loginPage, /persistAuthTokens\(result\.data, \{ remember: rememberMe \}\)/);
assert.match(loginPage, /goto\(redirectTo, \{ invalidateAll: true \}\)/);
assert.doesNotMatch(loginPage, /classifyFailure\(result\)/);
assert.doesNotMatch(loginPage, /baseUrl: "\/api\/v1"/);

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
