import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const sharePage = readFileSync("src/routes/share/[token]/+page.svelte", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### POST /share-links/{token}/redeem",
  "#### POST /workspaces/{workspace_id}/share-links/{token}/redeem"
);

assert.match(routeDoc, /Redeems a public workspace share link into a share-link guest session/);
assert.match(routeDoc, /anonymous\/public visitors who open a copied share URL/);
assert.match(routeDoc, /No `Authorization` header is required or read by this route/);
assert.match(routeDoc, /path `token` is the credential/);
assert.match(routeDoc, /active, unexpired, not exhausted/);
assert.match(routeDoc, /workspace is still active/);
assert.match(routeDoc, /viewer-level workspace access only/);
assert.match(routeDoc, /not an account session/);
assert.match(routeDoc, /`Idempotency-Key` \| No \| Max 160 characters/);
assert.match(routeDoc, /Blank\/whitespace-only values are treated as omitted/);
assert.match(routeDoc, /Body is optional/);
assert.match(routeDoc, /`guest_session_token` \| string or null \| No \| Max 256 characters/);
assert.match(
  routeDoc,
  /`200 OK` returns the share-link metadata plus a bearer guest-session token/
);
assert.match(routeDoc, /Treat both `token` and `guest_session_token` as sensitive bearer material/);
assert.match(routeDoc, /fresh redemption atomically increments `WorkspaceShareLink\.use_count`/);
assert.match(routeDoc, /Idempotent replay returns the existing redemption/);
assert.match(routeDoc, /Guest-session resume returns the existing redemption/);
assert.match(routeDoc, /invalid or expired `guest_session_token` is not accepted as a resume/);
assert.match(
  routeDoc,
  /Existing idempotent replays and guest-session resumes may still succeed after `max_uses`/
);
assert.match(routeDoc, /Do not send account access tokens or API keys/);
assert.match(routeDoc, /Treat `404` as terminal/);
assert.match(routeDoc, /\| `token` \| string \| Raw share-link token/);

for (const field of [
  "id",
  "workspace_id",
  "token",
  "share_url",
  "label",
  "role",
  "expires_at",
  "max_uses",
  "use_count",
  "created_at",
  "guest_session_token",
  "token_type",
  "redemption",
  "idempotency_key",
  "redeemed_at",
  "idempotent_replay",
  "resumed_session",
]) {
  assert.ok(routeDoc.includes(`"${field}"`), `doc includes response field ${field}`);
}
for (const status of ["200", "404", "422"]) {
  assert.match(routeDoc, new RegExp("\\| `" + status + "`"), `doc includes ${status}`);
}
assert.ok(routeDoc.includes("Share link not found or exhausted."));
assert.ok(teamsApi.includes("Share link not found or exhausted."));

const request = matchBlock(types, /export interface TeamsRedeemShareLinkRequest \{/);
assert.match(request, /guest_session_token\?: string \| null;/);
assert.doesNotMatch(request, /workspace_id|idempotency|token_type|redemption|share_url/);

const redemption = matchBlock(types, /export interface TeamsShareLinkRedemption \{/);
for (const shape of [
  /id: string;/,
  /idempotency_key: string \| null;/,
  /redeemed_at: string;/,
  /expires_at: string \| null;/,
  /idempotent_replay: boolean;/,
  /resumed_session: boolean;/,
]) {
  assert.match(redemption, shape);
}

const response = matchBlock(
  types,
  /export interface TeamsRedeemShareLinkResponse extends TeamsWorkspaceShareLink \{/
);
assert.match(response, /guest_session_token: string;/);
assert.match(response, /token_type: "bearer";/);
assert.match(response, /redemption: TeamsShareLinkRedemption;/);
assert.doesNotMatch(response, /is_active|expires_in_days|admin|owner/);

const failureType = matchDeclaration(types, /export type TeamsRedeemShareLinkFailureType =/);
for (const failure of ["share_link_not_found_or_exhausted", "validation", "unknown"]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /TeamsAccountAuthFailureType|workspace_scope_mismatch|share_guest_workspace_forbidden|admin_role_required|workspace_not_found|"share_link_not_found"|auth_missing|token_expired/
);

const redeemShareLink = matchMethodBlock(
  teamsApi,
  /  redeemShareLink\(\n\s+shareLinkToken: string,\n\s+body\?: TeamsRedeemShareLinkRequest,\n\s+idempotencyKey\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsRedeemShareLinkResponse>> \{/
);
assert.match(redeemShareLink, /mergeValidationResults\(/);
assert.match(redeemShareLink, /validateShareLinkTokenInput\(shareLinkToken\)/);
assert.match(redeemShareLink, /validateRedeemShareLinkInput\(body\)/);
assert.match(redeemShareLink, /validateShareLinkIdempotencyKeyInput\(idempotencyKey\)/);
assert.match(
  redeemShareLink,
  /validationFailure<TeamsRedeemShareLinkResponse>\(validation\.errors\)/
);
assert.match(redeemShareLink, /const headers = new Headers\(\)/);
assert.match(redeemShareLink, /normalizeOptionalHeaderValue\(idempotencyKey\)/);
assert.match(redeemShareLink, /headers\.set\("Idempotency-Key", normalizedIdempotencyKey\)/);
assert.match(
  redeemShareLink,
  /`\$\{TEAMS_BASE\}\/share-links\/\$\{encodeURIComponent\(shareLinkToken\)\}\/redeem`/
);
assert.match(redeemShareLink, /method: "POST"/);
assert.match(redeemShareLink, /body,/);
assert.match(redeemShareLink, /headers,/);
assert.match(redeemShareLink, /signal,/);
assert.match(redeemShareLink, /expectedStatuses: \[200\]/);
assert.doesNotMatch(
  redeemShareLink,
  /token:|auth:|method: "GET"|method: "DELETE"|method: "PATCH"|expectedStatuses: \[201\]|expectedStatuses: \[204\]/
);

assert.match(sharePage, /api\.iam\.teams\.redeemShareLink\(/);
assert.match(sharePage, /guest_session_token: guestSessionToken/);
assert.match(sharePage, /storeGuestSession\(token, result\.data\.guest_session_token\)/);
assert.match(sharePage, /classifyRedeemShareLinkFailure\(result\)/);
assert.doesNotMatch(sharePage, /acceptInvite|refreshAccountSession|auth_required|enterWorkspace/);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyRedeemShareLinkFailure\(failure: ApiFailure\): TeamsRedeemShareLinkFailureType \{/
);
assert.match(classifier, /return "share_link_not_found_or_exhausted"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /classifyTeamsAccountAuthFailure|accountAuthFailure|workspace_scope_mismatch|share_guest_workspace_forbidden|admin_role_required|workspace_not_found|"share_link_not_found"/
);

const tokenValidator = matchBlock(
  teamsApi,
  /function validateShareLinkTokenInput\(shareLinkToken: string\): ValidationResult \{/
);
assert.match(tokenValidator, /token is required/);
assert.doesNotMatch(tokenValidator, /UUID_PATTERN|workspace_id|target_user_id|email/);

const bodyValidator = matchBlock(
  teamsApi,
  /function validateRedeemShareLinkInput\(body\?: TeamsRedeemShareLinkRequest\): ValidationResult \{/
);
assert.match(bodyValidator, /if \(body === undefined\) return \{ valid: true, errors \}/);
assert.match(bodyValidator, /new Set\(\["guest_session_token"\]\)/);
assert.match(bodyValidator, /guest_session_token must be a string or null/);
assert.match(bodyValidator, /guest_session_token must be at most 256 characters/);
assert.doesNotMatch(bodyValidator, /workspace_id|email|role is required/);

const idempotencyValidator = matchBlock(
  teamsApi,
  /function validateShareLinkIdempotencyKeyInput\(idempotencyKey\?: string \| null\): ValidationResult \{/
);
assert.match(idempotencyValidator, /normalizeOptionalHeaderValue\(idempotencyKey\)/);
assert.match(idempotencyValidator, /if \(!normalized\) return \{ valid: true, errors \}/);
assert.match(idempotencyValidator, /Idempotency-Key must be at most 160 characters/);
assert.match(idempotencyValidator, /HTTP_HEADER_VALUE_PATTERN\.test\(normalized\)/);
assert.match(
  idempotencyValidator,
  /Idempotency-Key must contain only valid HTTP header characters/
);

const headerValuePattern = matchDeclaration(
  teamsApi,
  /const HTTP_HEADER_VALUE_PATTERN =/
);
assert.match(headerValuePattern, /\\t/);
assert.match(headerValuePattern, /\\x20-\\x7e/);
assert.match(headerValuePattern, /\\x80-\\xff/);

const idempotencyNormalizer = matchBlock(
  teamsApi,
  /function normalizeOptionalHeaderValue\(value\?: string \| null\): string \| null \{/
);
assert.match(idempotencyNormalizer, /value\?\.trim\(\)/);
assert.match(idempotencyNormalizer, /normalized\.length > 0 \? normalized : null/);

assert.ok(
  packageJson.scripts["test:teams-redeem-share-link"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-redeem-share-link"),
  "aggregate teams script runs redeem share link contract"
);

function sectionBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, `Missing section start: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, `Missing section end: ${endMarker}`);
  return source.slice(start, end);
}

function matchDeclaration(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing declaration start: ${startPattern}`);
  const semicolon = source.indexOf(";", start);
  assert.notEqual(semicolon, -1, `Missing declaration terminator for: ${startPattern}`);
  return source.slice(start, semicolon + 1);
}

function matchMethodBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing method start: ${startPattern}`);
  const signatureEnd = source.indexOf("):", start);
  assert.notEqual(signatureEnd, -1, `Missing method return type: ${startPattern}`);
  const open = source.indexOf("{", signatureEnd);
  assert.notEqual(open, -1, `Missing method body: ${startPattern}`);
  return readBalancedBlock(source, start, open);
}

function matchBlock(source, startPattern) {
  const start = source.search(startPattern);
  assert.notEqual(start, -1, `Missing block start: ${startPattern}`);
  const open = source.indexOf("{", start);
  if (open === -1) return matchDeclaration(source, startPattern);
  return readBalancedBlock(source, start, open);
}

function readBalancedBlock(source, start, open) {
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === "{") depth += 1;
    if (char === "}") {
      depth -= 1;
      if (depth === 0) return source.slice(start, index + 1);
    }
  }
  assert.fail("Missing closing brace");
}
