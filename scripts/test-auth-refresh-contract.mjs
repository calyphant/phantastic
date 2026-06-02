import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/auth.md");
const authApi = read("src/lib/api/iam/auth.ts");
const types = read("src/lib/api/types.ts");
const cookies = read("src/lib/utils/auth-cookies.ts");
const sharePage = read("src/routes/share/[token]/+page.svelte");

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

assertIncludes(docs, "#### POST /refresh `[public]`", "docs route heading");
assertIncludes(docs, "Public. Do not send an `Authorization` header", "docs public auth rule");
assertIncludes(docs, "`refresh_token`", "docs refresh token field");
assertIncludes(docs, "1–4096 chars", "docs refresh token length");
assertIncludes(docs, "`workspace_id`", "docs workspace field");
assertIncludes(
  docs,
  "Do not send `workspace_id` unless the user intentionally selected that workspace.",
  "docs workspace intent rule"
);
assertIncludes(docs, "Status: `200 OK`", "docs success status");
assertIncludes(docs, "replace both stored tokens", "docs token replacement");
assertIncludes(docs, "Never reuse the old refresh token", "docs single-use token rule");
assertIncludes(
  docs,
  "On `401`, treat the session as no longer refreshable",
  "docs session invalid rule"
);
assertIncludes(docs, "Not a member of the requested workspace.", "docs workspace forbidden detail");
for (const status of [
  "200 OK",
  "400 Bad Request",
  "401 Unauthorized",
  "403 Forbidden",
  "422 Unprocessable Entity",
]) {
  assertIncludes(docs, `\`${status}\``, `docs status ${status}`);
}

assertMatches(
  types,
  /export interface AuthRefreshRequest \{\s+refresh_token: string;\s+workspace_id\?: string \| null;\s+\}/,
  "refresh request type exact fields"
);
assertMatches(
  types,
  /export interface AuthTokens \{\s+access_token: string;\s+refresh_token: string;\s+token_type: "bearer";\s+\}/,
  "refresh response token type"
);
assertMatches(types, /export type AuthRefreshFailureType =/, "refresh failure union exists");
for (const failureType of [
  "validation",
  "invalid_token_type",
  "session_invalid",
  "workspace_forbidden",
  "unknown",
]) {
  assertIncludes(types, `"${failureType}"`, `refresh failure type ${failureType}`);
}

const refreshMethod = matchBlock(
  authApi,
  /  refresh\(body: AuthRefreshRequest\): Promise<ApiResult<AuthTokens>> \{/,
  "refresh method"
);
assertIncludes(refreshMethod, "this.validateRefreshInput(body)", "refresh validates body first");
assertIncludes(refreshMethod, "`${AUTH_BASE}/refresh`", "refresh route");
assertIncludes(refreshMethod, 'method: "POST"', "refresh method");
assertIncludes(refreshMethod, "body,", "refresh body forwarded");
assertIncludes(refreshMethod, "expectedStatuses: [200]", "refresh expected status");
assert.doesNotMatch(refreshMethod, /token:/, "refresh must not send Authorization token");
assert.doesNotMatch(refreshMethod, /auth:\s*true/, "refresh must remain public");

const refreshValidation = matchBlock(
  authApi,
  /  validateRefreshInput\(body: AuthRefreshRequest\): ValidationResult \{/,
  "refresh validator"
);
assertIncludes(
  refreshValidation,
  "validateRefreshToken(body.refresh_token)",
  "validator checks refresh token"
);
assertIncludes(
  refreshValidation,
  "validateOptionalUuid(body.workspace_id)",
  "validator checks optional workspace UUID"
);
assertIncludes(authApi, "const REFRESH_TOKEN_MAX_LENGTH = 4096;", "refresh max constant");
assertIncludes(
  authApi,
  "refresh_token must be at most 4096 characters",
  "refresh max validation message"
);
assertIncludes(authApi, "workspace_id must be a valid UUID", "workspace UUID validation message");

const classifier = matchBlock(
  authApi,
  /  classifyRefreshFailure\(failure: ApiFailure\): AuthRefreshFailureType \{/,
  "refresh classifier"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 422) return "validation";',
  "classifier 422"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 400) return "invalid_token_type";',
  "classifier 400"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 401) return "session_invalid";',
  "classifier 401"
);
assertIncludes(
  classifier,
  'if (failure.meta.status === 403) return "workspace_forbidden";',
  "classifier 403"
);
assert.doesNotMatch(
  classifier,
  /status === (429|503)/,
  "classifier must not invent undocumented statuses"
);

assertIncludes(
  cookies,
  "export function readRefreshToken(): string | null",
  "cookies expose refresh reader"
);
assertIncludes(cookies, "return readAuthCookie(REFRESH_COOKIE);", "cookies read refresh cookie");
assertIncludes(
  cookies,
  "persistAuthTokens(tokens: AuthTokens)",
  "cookies persist replacement tokens"
);
assertIncludes(cookies, "clearAuthTokens(): void", "cookies clear invalid sessions");

assertIncludes(sharePage, "readRefreshToken()", "share page reads latest refresh token");
assertIncludes(sharePage, "api.iam.auth.refresh", "share page calls refresh API");
assertIncludes(sharePage, "refresh_token: refreshToken", "share page sends stored refresh token");
assertIncludes(
  sharePage,
  "workspace_id: data.workspace_id",
  "share page only sends selected invite workspace"
);
assertIncludes(
  sharePage,
  "persistAuthTokens(refreshResult.data)",
  "share page stores rotated tokens"
);
assertIncludes(
  sharePage,
  "classifyRefreshFailure(refreshResult)",
  "share page classifies refresh failures"
);
assertIncludes(
  sharePage,
  'refreshFailure === "session_invalid"',
  "share page handles invalid session"
);
assertIncludes(
  sharePage,
  'refreshFailure === "invalid_token_type"',
  "share page handles invalid token type"
);
assertIncludes(
  sharePage,
  'refreshFailure === "workspace_forbidden"',
  "share page handles workspace forbidden"
);
assertIncludes(sharePage, "clearAuthTokens();", "share page clears unrefreshable sessions");
assert.doesNotMatch(
  sharePage,
  /refresh_token:\s*null/,
  "share page must not send null refresh token"
);

console.log("Auth refresh contract is aligned.");
