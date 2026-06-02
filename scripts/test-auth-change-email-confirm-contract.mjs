import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/auth.md");
const authApi = read("src/lib/api/iam/auth.ts");
const types = read("src/lib/api/types.ts");
const confirmPage = read("src/routes/(auth)/change-email/confirm/+page.svelte");
const authLayout = read("src/routes/(auth)/+layout.server.ts");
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

assertIncludes(docs, "#### POST /change-email/confirm `[public]`", "docs route heading");
assertIncludes(docs, "Public. Do not send an `Authorization` header.", "docs public auth rule");
assertIncludes(docs, "`token`", "docs token field");
assertIncludes(docs, "1–128 chars", "docs token length");
assertIncludes(docs, "only `A-Z`, `a-z`, `0-9`, `_`, `-`", "docs URL-safe token rule");
assertIncludes(docs, "Status: `204 No Content`", "docs no-content response");
assertIncludes(docs, "On `204`, show success and send the user to login.", "docs success behavior");
assertIncludes(docs, "Do not keep using old tokens after success", "docs clear old tokens");
assertIncludes(docs, "On `400`, show an invalid/expired-link state", "docs invalid state behavior");
assertIncludes(
  docs,
  "This route does not return a stable application-level `code` field yet.",
  "docs no stable code enum"
);
for (const status of [
  "204 No Content",
  "400 Bad Request",
  "422 Unprocessable Entity",
  "429 Too Many Requests",
  "503 Service Unavailable",
]) {
  assertIncludes(docs, `\`${status}\``, `docs status ${status}`);
}

assertMatches(
  types,
  /export interface AuthChangeEmailConfirmRequest \{\s+token: string;\s+\}/,
  "confirm request type exact fields"
);
assertMatches(
  types,
  /export type AuthChangeEmailConfirmFailureType =/,
  "confirm failure union exists"
);
for (const failureType of [
  "validation",
  "token_invalid_or_expired",
  "rate_limited",
  "temporarily_unavailable",
  "unknown",
]) {
  assertIncludes(types, `"${failureType}"`, `confirm failure type ${failureType}`);
}

const confirmMethod = matchBlock(
  authApi,
  /  confirmEmailChange\(\n\s+tokenOrBody: string \| AuthChangeEmailConfirmRequest\n\s+\): Promise<ApiResult<void>> \{/,
  "confirmEmailChange method"
);
assertIncludes(
  confirmMethod,
  "validateChangeEmailConfirmInput(body)",
  "confirm validates body first"
);
assertIncludes(confirmMethod, "`${AUTH_BASE}/change-email/confirm`", "confirm route");
assertIncludes(confirmMethod, 'method: "POST"', "confirm method");
assertIncludes(confirmMethod, "body,", "confirm body forwarded");
assertIncludes(confirmMethod, "expectedStatuses: [204]", "confirm expected status");
assert.doesNotMatch(
  confirmMethod,
  /token: accessToken/,
  "confirm must not send Authorization token"
);
assert.doesNotMatch(confirmMethod, /auth:\s*true/, "confirm must remain public");

const validator = matchBlock(
  authApi,
  /  validateChangeEmailConfirmInput\(body: AuthChangeEmailConfirmRequest\): ValidationResult \{/,
  "change-email confirm validator"
);
assertIncludes(
  validator,
  "validateOpaqueToken(body.token)",
  "validator enforces opaque token rules"
);
assertIncludes(authApi, "const OPAQUE_TOKEN_MAX_LENGTH = 128;", "token max constant");
assertIncludes(
  authApi,
  "const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]+$/;",
  "token pattern constant"
);

const classifier = matchBlock(
  authApi,
  /  classifyChangeEmailConfirmFailure\(failure: ApiFailure\): AuthChangeEmailConfirmFailureType \{/,
  "change-email confirm classifier"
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

assertIncludes(
  confirmPage,
  'const token = $derived($page.url.searchParams.get("token") ?? "");',
  "page reads token query param"
);
assertIncludes(
  confirmPage,
  "validateChangeEmailConfirmInput({ token })",
  "page validates token before submit"
);
assertIncludes(confirmPage, "api.iam.auth.confirmEmailChange({ token })", "page calls confirm API");
assertIncludes(
  confirmPage,
  "classifyChangeEmailConfirmFailure(result)",
  "page classifies failures"
);
assertIncludes(confirmPage, "clearAuthTokens();", "page clears old tokens after success");
assertIncludes(
  confirmPage,
  'goto("/login?email_changed=1", { invalidateAll: true })',
  "page redirects to login after success"
);
assertIncludes(
  confirmPage,
  "Old sessions were invalidated",
  "page tells user old sessions are invalidated"
);
assertIncludes(
  confirmPage,
  "restart email change from account settings",
  "page invalid link restart guidance"
);
for (const state of ["invalid", "rate_limited", "unavailable", "error", "success"]) {
  assertIncludes(confirmPage, `viewState = "${state}"`, `page handles ${state} state`);
}
assert.doesNotMatch(
  confirmPage,
  /persistAuthTokens\(/,
  "confirm success must not persist old/new tokens"
);
assertIncludes(
  cookies,
  "export function clearAuthTokens(): void",
  "cookie utility can clear auth tokens"
);
assertIncludes(
  authLayout,
  'if (url.pathname === "/change-email/confirm") return;',
  "auth layout allows public confirm route"
);

console.log("Auth change-email confirm contract is aligned.");
