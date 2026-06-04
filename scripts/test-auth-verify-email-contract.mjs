import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const authDoc = readFileSync("src/docs/api/auth.md", "utf8");
const authApi = readFileSync("src/lib/api/iam/auth.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const verifyPage = readFileSync("src/routes/(auth)/verify-email/+page.svelte", "utf8");

assert.match(authDoc, /#### POST \/verify-email `\[public\]`/);
assert.match(authDoc, /Status: `201 Created`/);
assert.match(authDoc, /Do not send an `Authorization` header for this route\./);
assert.match(
  authDoc,
  /On `409`, show a short “verification already in progress” message and retry after a brief delay\./
);

const verifyRequest = matchBlock(types, /export interface AuthVerifyEmailRequest \{/);
assert.match(verifyRequest, /token: string;/);
assert.match(types, /export type AuthVerifyEmailFailureType =/);
assert.match(types, /"verification_in_progress"/);

const verifyMethod = matchBlock(
  authApi,
  /  verifyEmail\(tokenOrBody: string \| AuthVerifyEmailRequest\): Promise<ApiResult<AuthTokens>> \{/
);
assert.match(verifyMethod, /validateVerifyEmailInput\(body\)/);
assert.match(verifyMethod, /`\$\{AUTH_BASE\}\/verify-email`/);
assert.match(verifyMethod, /method: "POST"/);
assert.match(verifyMethod, /body,/);
assert.match(verifyMethod, /expectedStatuses: \[201\]/);
assert.doesNotMatch(verifyMethod, /\n\s+token:/);
assert.doesNotMatch(verifyMethod, /auth: true/);

const verifyValidation = matchBlock(
  authApi,
  /  validateVerifyEmailInput\(body: AuthVerifyEmailRequest\): ValidationResult \{/
);
assert.match(verifyValidation, /validateOpaqueToken\(body\.token\)/);
assert.match(authApi, /OPAQUE_TOKEN_MAX_LENGTH = 128/);
assert.match(authApi, /OPAQUE_TOKEN_PATTERN = \^?\/\^\[A-Za-z0-9_-\]\+\$\//);

const verifyClassifier = matchBlock(
  authApi,
  /  classifyVerifyEmailFailure\(failure: ApiFailure\): AuthVerifyEmailFailureType \{/
);
assert.match(verifyClassifier, /status === 400/);
assert.match(verifyClassifier, /status === 409/);
assert.match(verifyClassifier, /status === 422/);
assert.match(verifyClassifier, /status === 429/);
assert.match(verifyClassifier, /status === 503/);
assert.doesNotMatch(verifyClassifier, /410/);

assert.match(verifyPage, /const api = createCalyphantApi\(\);/);
assert.match(
  verifyPage,
  /type State = "verifying" \| "in_progress" \| "success" \| "expired" \| "invalid" \| "error";/
);
assert.match(verifyPage, /MAX_VERIFY_ATTEMPTS = 3/);
assert.match(verifyPage, /VERIFY_RETRY_DELAY_MS = 1800/);
assert.match(verifyPage, /verifyEmail\(\{ token \}\)/);
assert.match(verifyPage, /persistAuthTokens\(result\.data\)/);
assert.match(verifyPage, /classifyVerifyEmailFailure\(result\)/);
assert.match(
  verifyPage,
  /failureType === "verification_in_progress" && attempt < MAX_VERIFY_ATTEMPTS/
);
assert.match(
  verifyPage,
  /setTimeout\(\(\) => void verify\(attempt \+ 1\), VERIFY_RETRY_DELAY_MS\)/
);
assert.match(verifyPage, /return \(\) => \{\n\s+active = false;\n\s+clearTimers\(\);\n\s+\};/);
assert.doesNotMatch(verifyPage, /\.trim\(\)/);
assert.doesNotMatch(verifyPage, /status === 410/);

assert.match(verifyPage, /RESEND_COOLDOWN_SECONDS = 60/);
assert.match(
  verifyPage,
  /let resendEmail = \$state\(untrack\(\(\) => \$page\.url\.searchParams\.get\("email"\) \?\? ""\)\)/
);
assert.match(verifyPage, /validateResendVerificationInput\(\{ email: normalizedEmail \}\)/);
assert.match(verifyPage, /resendVerification\(\{ email: normalizedEmail \}\)/);
assert.match(verifyPage, /classifyResendVerificationFailure\(result\)/);
assert.match(verifyPage, /recoveryState = "check_inbox"/);
assert.match(verifyPage, /startCooldown\(\)/);
assert.match(verifyPage, /role="timer"/);
assert.match(
  verifyPage,
  /For privacy, resend responses never reveal whether an email is registered\./
);
assert.doesNotMatch(verifyPage, /persistAuthTokens\(result\.data, \{/);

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
