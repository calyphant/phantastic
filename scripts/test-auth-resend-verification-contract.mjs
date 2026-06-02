import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const authDoc = readFileSync("src/docs/api/auth.md", "utf8");
const authApi = readFileSync("src/lib/api/iam/auth.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const resendPage = readFileSync("src/routes/(auth)/resend-verification/+page.svelte", "utf8");

assert.match(authDoc, /#### POST \/resend-verification `\[public\]`/);
assert.match(authDoc, /Status: `202 Accepted`/);
assert.match(authDoc, /Do not send an `Authorization` header for this route\./);
assert.match(authDoc, /Start a resend cooldown in the UI after `202`/);
assert.match(
  authDoc,
  /Do not reveal whether the email is registered, pending verification, already verified, or unknown\./
);

const resendRequest = matchBlock(types, /export interface AuthResendVerificationRequest \{/);
assert.match(resendRequest, /email: string;/);
const resendResponse = matchBlock(types, /export interface AuthResendVerificationResponse \{/);
assert.match(resendResponse, /message: string;/);
assert.match(types, /export type AuthResendVerificationFailureType =/);

const resendMethod = matchBlock(
  authApi,
  /  resendVerification\(\n\s+emailOrBody: string \| AuthResendVerificationRequest\n\s+\): Promise<ApiResult<AuthResendVerificationResponse>> \{/
);
assert.match(resendMethod, /validateResendVerificationInput\(body\)/);
assert.match(resendMethod, /`\$\{AUTH_BASE\}\/resend-verification`/);
assert.match(resendMethod, /method: "POST"/);
assert.match(resendMethod, /body,/);
assert.match(resendMethod, /expectedStatuses: \[202\]/);
assert.doesNotMatch(resendMethod, /\n\s+token:/);
assert.doesNotMatch(resendMethod, /auth: true/);

const resendValidation = matchBlock(
  authApi,
  /  validateResendVerificationInput\(body: AuthResendVerificationRequest\): ValidationResult \{/
);
assert.match(resendValidation, /validateEmail\(body\.email\)/);
assert.match(authApi, /EMAIL_MAX_LENGTH = 255/);

const resendClassifier = matchBlock(
  authApi,
  /  classifyResendVerificationFailure\(failure: ApiFailure\): AuthResendVerificationFailureType \{/
);
assert.match(resendClassifier, /status === 422/);
assert.match(resendClassifier, /status === 429/);
assert.match(resendClassifier, /status === 503/);
assert.doesNotMatch(resendClassifier, /400/);
assert.doesNotMatch(resendClassifier, /409/);

assert.match(resendPage, /const api = createCalyphantApi\(\);/);
assert.match(resendPage, /RESEND_COOLDOWN_SECONDS = 60/);
assert.match(resendPage, /validateResendVerificationInput\(\{ email: normalizedEmail \}\)/);
assert.match(resendPage, /resendVerification\(\{ email: normalizedEmail \}\)/);
assert.match(resendPage, /classifyResendVerificationFailure\(result\)/);
assert.match(resendPage, /startCooldown\(\)/);
assert.match(resendPage, /role="timer"/);
assert.match(resendPage, /generic 202 response must not reveal account state/);
assert.match(resendPage, /Use the newest email if more than one arrives/);
assert.doesNotMatch(resendPage, /persistAuthTokens/);
assert.doesNotMatch(resendPage, /goto\(/);
assert.doesNotMatch(resendPage, /classifyFailure\(result\)/);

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
