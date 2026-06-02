import { existsSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/auth.md");
const authApi = read("src/lib/api/iam/auth.ts");
const types = read("src/lib/api/types.ts");
const profilePage = read("src/routes/(app)/settings/profile/+page.svelte");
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
assertIncludes(
  docs,
  "On `204`, show success in Profile settings without automatically redirecting.",
  "docs success behavior"
);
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
  profilePage,
  'const emailChangeToken = $derived.by(() => $page.url.searchParams.get("token")?.trim() ?? "");',
  "profile page reads token query param"
);
assertIncludes(
  profilePage,
  "validateChangeEmailConfirmInput({ token })",
  "profile page validates token before submit"
);
assertIncludes(
  profilePage,
  "api.iam.auth.confirmEmailChange({ token })",
  "profile page calls confirm API"
);
assertIncludes(
  profilePage,
  "classifyChangeEmailConfirmFailure(result)",
  "profile page classifies failures"
);
assertIncludes(profilePage, "clearAuthTokens();", "profile page clears old tokens after success");
const profileConfirmBlock = matchBlock(
  profilePage,
  /  async function confirmEmailChange\(token: string, isActive: \(\) => boolean\) \{/,
  "profile confirmEmailChange function"
);
assert.doesNotMatch(
  profileConfirmBlock,
  /goto\(\s*["']\/login|window\.location\.href\s*=\s*["']\/login/,
  "email-change confirmation must not redirect to login"
);
assertIncludes(
  profilePage,
  "Existing sessions were invalidated",
  "profile page tells user old sessions are invalidated"
);
assertIncludes(
  profilePage,
  "This email-change link is expired, already used, stale, or no longer available.",
  "profile page invalid link guidance"
);
for (const state of ["invalid", "rate_limited", "unavailable", "error", "success"]) {
  assertIncludes(
    profilePage,
    `emailChangeConfirmState = "${state}"`,
    `profile page handles ${state} state`
  );
}
assert.doesNotMatch(
  profileConfirmBlock,
  /persistAuthTokens\(/,
  "confirm success must not persist old/new tokens"
);
assertIncludes(
  cookies,
  "export function clearAuthTokens(): void",
  "cookie utility can clear auth tokens"
);
assertIncludes(
  profilePage,
  'import EmailInput from "$lib/components/ui/EmailInput.svelte";',
  "profile uses email validator component"
);
assertIncludes(profilePage, "<EmailInput", "profile renders email validator component");
assert.ok(
  !existsSync("src/routes/(auth)/change-email/confirm/+page.svelte"),
  "misplaced auth confirmation route must be removed"
);
assert.doesNotMatch(
  read("src/routes/(auth)/+layout.server.ts"),
  /change-email\/confirm/,
  "auth layout must not special-case removed confirm route"
);

console.log("Auth change-email confirm contract is aligned.");
