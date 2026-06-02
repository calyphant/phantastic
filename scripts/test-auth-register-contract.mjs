import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const authDoc = readFileSync("src/docs/api/auth.md", "utf8");
const authApi = readFileSync("src/lib/api/iam/auth.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const client = readFileSync("src/lib/api/client.ts", "utf8");
const registerPage = readFileSync("src/routes/(auth)/register/+page.svelte", "utf8");

assert.match(authDoc, /#### POST \/register `\[public\]`/);
assert.match(authDoc, /Status: `202 Accepted`/);
assert.match(authDoc, /Do not send an `Authorization` header for this route\./);

const registerType = matchBlock(types, /export interface AuthRegisterRequest \{/);
assert.match(registerType, /email: string;/);
assert.match(registerType, /password: string;/);
assert.match(registerType, /full_name\?: string \| null;/);
assert.doesNotMatch(registerType, /plan/);

const registerMethod = matchBlock(
  authApi,
  /  register\(body: AuthRegisterRequest\): Promise<ApiResult<AuthRegisterResponse>> \{/
);
assert.match(registerMethod, /validateRegisterInput\(body\)/);
assert.match(registerMethod, /`\$\{AUTH_BASE\}\/register`/);
assert.match(registerMethod, /method: "POST"/);
assert.match(registerMethod, /body,/);
assert.match(registerMethod, /expectedStatuses: \[202\]/);
assert.doesNotMatch(registerMethod, /token:/);
assert.doesNotMatch(registerMethod, /auth: true/);

const registerValidation = matchBlock(
  authApi,
  /  validateRegisterInput\(body: AuthRegisterRequest\): ValidationResult \{/
);
assert.match(registerValidation, /validateEmail\(body\.email\)/);
assert.match(registerValidation, /validatePassword\(body\.password\)/);
assert.match(registerValidation, /validateOptionalFullName\(body\.full_name\)/);
assert.match(authApi, /EMAIL_MAX_LENGTH = 255/);
assert.match(authApi, /NAME_MAX_LENGTH = 120/);
assert.match(authApi, /PASSWORD_MIN_LENGTH = 8/);
assert.match(authApi, /PASSWORD_MAX_LENGTH = 128/);

const registerClassifier = matchBlock(
  authApi,
  /  classifyRegisterFailure\(failure: ApiFailure\): AuthRegisterFailureType \{/
);
assert.match(registerClassifier, /status === 422/);
assert.match(registerClassifier, /status === 429/);
assert.match(registerClassifier, /status === 503/);
assert.doesNotMatch(registerClassifier, /409/);

const headersMethod = matchBlock(
  client,
  /  private headers\(options: RequestOptions\): Headers \{/
);
assert.match(headersMethod, /options\.auth \? this\.getAccessToken\?\.\(\) : undefined/);

assert.match(registerPage, /const api = createCalyphantApi\(\);/);
assert.match(registerPage, /POST \/register does not accept a plan field\./);
assert.doesNotMatch(registerPage, /body\.plan/);
assert.doesNotMatch(registerPage, /\.\.\.\(plan \? \{ plan \}/);
assert.doesNotMatch(registerPage, /status === 409/);
assert.match(registerPage, /classifyRegisterFailure\(result\)/);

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
