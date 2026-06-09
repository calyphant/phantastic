import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const read = (path) => readFileSync(path, "utf8");

const docs = read("src/docs/api/auth.md");
const authApi = read("src/lib/api/iam/auth.ts");
const types = read("src/lib/api/types.ts");
const cookies = read("src/lib/utils/auth-cookies.ts");
const sharePage = read("src/routes/share/[token]/+page.svelte");
const session = read("src/lib/utils/auth-session.ts");
const workspaceEntry = read("src/lib/utils/workspace-entry.ts");
const loginPage = read("src/routes/(auth)/login/+page.svelte");
const workspacesPage = read("src/routes/(app)/workspaces/+page.svelte");
const newWorkspacePage = read("src/routes/(app)/workspaces/new/+page.svelte");
const onboardingPage = read("src/routes/(app)/onboarding/+page.svelte");
const workspaceLayout = read("src/routes/(app)/w/[workspaceSlug]/+layout.svelte");
const workspaceServerLayout = read("src/routes/(app)/w/[workspaceSlug]/+layout.server.ts");
const hooks = read("src/hooks.server.ts");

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
  "persistAuthTokens(tokens: AuthTokens, options: PersistAuthTokenOptions = {})",
  "cookies persist replacement tokens with remember policy"
);
assertIncludes(cookies, 'accessScope?: "current" | "account";', "cookies type scoped access writes");
assertIncludes(cookies, 'const ACCOUNT_ACCESS_COOKIE = "caly_account_access";', "cookies keep account access separate");
assertIncludes(hooks, 'event.cookies.get("caly_account_access")', "server reads account access cookie");
assertIncludes(hooks, "event.locals.accountAccessToken", "server exposes account access token");
assertIncludes(hooks, "const tokenCandidates = [accessToken, accountAccessToken];", "server falls back to account token for app shell auth");
assertIncludes(
  cookies,
  'const accessCookie = options.accessScope === "account" ? ACCOUNT_ACCESS_COOKIE : ACCESS_COOKIE;',
  "account refresh does not overwrite selected workspace access cookie"
);
assertIncludes(cookies, "readAuthRememberPreference(): boolean", "cookies expose remember policy");
assertIncludes(
  cookies,
  "const remember = options.remember ?? readAuthRememberPreference();",
  "token replacements preserve stored remember policy"
);
assertIncludes(
  cookies,
  "remember ? ACCESS_MAX_AGE_SECONDS : undefined",
  "access cookie follows remember policy"
);
assertIncludes(cookies, "clearAuthTokens(): void", "cookies clear invalid sessions");

assertIncludes(session, "export type RefreshScope", "session exposes refresh scopes");
assertIncludes(session, 'kind: "account"', "session exposes account refresh scope");
assertIncludes(session, 'kind: "workspace"', "session exposes workspace refresh scope");
assertIncludes(session, "refreshAccountSession()", "session exposes account-scoped refresh helper");
assertIncludes(
  session,
  "refreshWorkspaceSession(workspaceId: string)",
  "session exposes workspace-scoped refresh helper"
);
assertIncludes(session, "readRefreshToken()", "session reads latest refresh token");
assertIncludes(session, "api.iam.auth.refresh", "session calls refresh API");
assertIncludes(
  session,
  "{ refresh_token: refreshToken }",
  "session sends account-scoped refresh without workspace_id"
);
assertIncludes(
  session,
  "{ refresh_token: refreshToken, workspace_id: scope.workspaceId }",
  "session sends workspace-scoped refresh only for selected workspace"
);
assertIncludes(session, "persistAuthTokens(result.data, {", "session stores rotated tokens");
assertIncludes(
  session,
  "remember: readAuthRememberPreference(),",
  "session stores rotated tokens with original remember policy"
);
assertIncludes(
  session,
  'accessScope: scope.kind === "account" ? "account" : "current",',
  "account refresh stores account access without clobbering workspace access"
);
assertIncludes(session, "classifyRefreshFailure(result)", "session classifies refresh failures");
assertIncludes(session, 'failureType === "session_invalid"', "session handles invalid session");
assertIncludes(
  session,
  'failureType === "invalid_token_type"',
  "session handles invalid token type"
);
assertIncludes(
  session,
  'failureType === "validation"',
  "session handles malformed stored refresh token"
);
assertIncludes(
  session,
  "reason: failureType",
  "session returns workspace forbidden without inventing status"
);
assertIncludes(session, "clearAuthTokens();", "session clears unrefreshable sessions");
assertIncludes(session, "refreshInFlight", "session coordinates same-tab refresh calls");
assertIncludes(session, "REFRESH_LOCK_KEY", "session coordinates cross-tab refresh calls");
assertIncludes(
  session,
  "function getRefreshLockStorage(): Storage | null",
  "session isolates refresh lock storage access"
);
assertIncludes(
  session,
  "return typeof globalThis.localStorage === \"undefined\" ? null : globalThis.localStorage;",
  "session catches denied localStorage access"
);
assertIncludes(
  session,
  'if (!storage) return "unavailable";',
  "session does not bypass refresh locking when storage is unavailable"
);
assertIncludes(
  session,
  "function acquireBrowserRefreshLock(owner: string): Promise<RefreshLockHandle | null>",
  "session uses browser lock fallback when storage is unavailable"
);
assertIncludes(
  session,
  "if (!locks) return null;",
  "session fails visibly without safe fallback locking"
);
assertIncludes(
  session,
  'if (attempt === "unavailable")',
  "session branches storage denial into fallback coordination"
);
assert.doesNotMatch(
  session,
  /if \(!storage\) return true;/,
  "session must not treat unavailable storage as acquired lock"
);
assertIncludes(session, "REFRESH_LOCK_RENEW_MS", "session renews held refresh locks");
assertIncludes(
  session,
  "function renewRefreshLock(owner: string): void",
  "session extends active locks"
);
assertIncludes(
  session,
  "setInterval(() => renewRefreshLock(owner), REFRESH_LOCK_RENEW_MS)",
  "session keeps the lock alive while refresh is in flight"
);
assertIncludes(session, "clearInterval(renewal)", "session stops lock renewal after refresh completes");
assertIncludes(session, "BroadcastChannel", "session broadcasts refresh outcomes across tabs");
assert.doesNotMatch(session, /refresh_token:\s*null/, "session must not send null refresh token");

assertIncludes(
  workspaceEntry,
  "export interface WorkspaceEntryTarget",
  "workspace entry target type"
);
assertIncludes(workspaceEntry, "id: string;", "workspace entry requires workspace id");
assertIncludes(workspaceEntry, "slug: string;", "workspace entry requires workspace slug");
assertIncludes(
  workspaceEntry,
  "hasPreparedWorkspaceScope(workspaceId: string)",
  "workspace entry records the currently prepared workspace scope"
);
assertIncludes(
  workspaceEntry,
  "export async function prepareWorkspaceEntry",
  "workspace entry exposes non-navigating preparation"
);
assertIncludes(
  workspaceEntry,
  "refreshWorkspaceSession(workspace.id)",
  "workspace entry refreshes with explicit selected workspace id"
);
assertIncludes(
  workspaceEntry,
  "clearAuthTokens();",
  "workspace entry clears unrefreshable sessions"
);
assertIncludes(
  workspaceEntry,
  "await goto(entry.href, { invalidateAll: true })",
  "workspace entry navigates only after workspace-scoped refresh succeeds"
);
assertIncludes(
  workspaceEntry,
  'result.reason === "workspace_forbidden"',
  "workspace entry maps workspace forbidden separately from session loss"
);
assert.doesNotMatch(
  workspaceEntry,
  /refresh_token:\s*null/,
  "workspace entry must not send null refresh token"
);

assertIncludes(
  loginPage,
  'target.startsWith("/w/")',
  "login keeps redirects account-scoped by rejecting direct workspace URLs"
);
assertIncludes(workspacesPage, "refreshAccountSession()", "workspace list refreshes account scope");
assertIncludes(
  workspacesPage,
  "listWorkspaces(accountSession.accessToken)",
  "workspace list uses account-scoped access token"
);
assertIncludes(
  workspacesPage,
  "enterWorkspace({ id: ws.id, slug: ws.slug })",
  "workspace list enters workspace through scoped entry helper"
);
assertIncludes(newWorkspacePage, "refreshAccountSession()", "new workspace refreshes account scope");
assertIncludes(
  newWorkspacePage,
  "accountSession.accessToken",
  "new workspace uses account-scoped access token"
);
assertIncludes(
  newWorkspacePage,
  "enterWorkspace({ id: data.id, slug: data.slug })",
  "new workspace page enters created workspace through scoped entry helper"
);
assertIncludes(onboardingPage, "refreshAccountSession()", "onboarding refreshes account scope");
assertIncludes(
  onboardingPage,
  "accountSession.accessToken",
  "onboarding workspace creation uses account-scoped access token"
);
assertIncludes(
  onboardingPage,
  "prepareWorkspaceEntry(createdWorkspace)",
  "onboarding prepares workspace scope before workspace-local setup"
);
assertIncludes(
  onboardingPage,
  "enterWorkspace(createdWorkspace)",
  "onboarding final navigation enters workspace through scoped entry helper"
);
assertIncludes(
  workspaceLayout,
  "hasPreparedWorkspaceScope(workspace.id)",
  "workspace layout does not duplicate scoped refresh after explicit entry"
);
assertIncludes(
  workspaceLayout,
  "prepareWorkspaceEntry({ id: workspace.id, slug })",
  "workspace layout prepares workspace scope for direct workspace route entry"
);
assertIncludes(
  workspaceServerLayout,
  "getAccessToken: () => locals.accountAccessToken",
  "workspace server layout configures Teams account-route auth from account access only"
);
assertIncludes(
  workspaceServerLayout,
  "listWorkspaces(locals.accountAccessToken)",
  "workspace server layout resolves slug with account-scoped access only"
);
assertIncludes(
  workspaceLayout,
  "if (destroyed) return;",
  "workspace layout cancels async setup after teardown"
);
assertIncludes(sharePage, "redeemShareLink(", "share page redeems public workspace share links");
assertIncludes(
  sharePage,
  "guest_session_token: guestSessionToken",
  "share page resumes existing guest sessions"
);
assertIncludes(
  sharePage,
  "storeGuestSession(token, result.data.guest_session_token)",
  "share page stores redeemed guest session token"
);
assert.doesNotMatch(sharePage, /acceptInvite|refreshAccountSession/, "share page does not treat share links as invites");
assert.doesNotMatch(sharePage, /refresh_token:\s*null/, "share page must not send null refresh token");

console.log("Auth refresh contract is aligned.");
