import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const teamsDoc = readFileSync("src/docs/api/teams.md", "utf8");
const teamsApi = readFileSync("src/lib/api/iam/teams.ts", "utf8");
const types = readFileSync("src/lib/api/types.ts", "utf8");
const packageJson = JSON.parse(readFileSync("package.json", "utf8"));

const routeDoc = sectionBetween(
  teamsDoc,
  "#### POST /workspaces/{workspace_id}/share-links/{token}/redeem",
  "#### WebSocket /workspaces/{workspace_id}/ws"
);

assert.match(routeDoc, /Redeems a share link through a workspace-qualified compatibility path/);
assert.match(routeDoc, /caller already has the expected workspace context/);
assert.match(routeDoc, /backend to reject tokens that do not belong to that workspace/);
assert.match(routeDoc, /No `Authorization` header is required or read by this route/);
assert.match(
  routeDoc,
  /path `token` is the share-link credential, and `workspace_id` is a workspace guard/
);
assert.match(routeDoc, /share link belongs to `workspace_id`/);
assert.match(routeDoc, /If the token belongs to another workspace/);
assert.match(routeDoc, /viewer-level workspace access only/);
assert.match(routeDoc, /not an account session/);
assert.match(routeDoc, /`Idempotency-Key` \| No \| Max 160 characters/);
assert.match(routeDoc, /Blank\/whitespace-only values are treated as omitted/);
assert.match(routeDoc, /No request body and no query parameters/);
assert.match(routeDoc, /intentionally does not accept `guest_session_token`/);
assert.match(routeDoc, /same response shape as `POST \/share-links\/\{token\}\/redeem`/);
assert.match(routeDoc, /Treat both `token` and `guest_session_token` as sensitive bearer material/);
assert.match(routeDoc, /Always matches the path `workspace_id` on success/);
assert.match(routeDoc, /`redemption.resumed_session` \| boolean \| Always `false`/);
assert.match(routeDoc, /fresh redemption atomically increments `WorkspaceShareLink\.use_count`/);
assert.match(routeDoc, /Idempotent replay returns the existing redemption/);
assert.match(routeDoc, /cannot resume by guest-session token/);
assert.match(
  routeDoc,
  /token for another workspace is indistinguishable from an unavailable token/
);
assert.match(routeDoc, /Do not send account access tokens or API keys/);
assert.match(routeDoc, /Do not send a JSON body/);
assert.match(routeDoc, /Treat `404` as terminal for this workspace-qualified attempt/);
assert.match(routeDoc, /\| `workspace_id` \| UUID string \|/);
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

const response = matchBlock(
  types,
  /export interface TeamsRedeemShareLinkResponse extends TeamsWorkspaceShareLink \{/
);
assert.match(response, /guest_session_token: string;/);
assert.match(response, /token_type: "bearer";/);
assert.match(response, /redemption: TeamsShareLinkRedemption;/);
assert.doesNotMatch(response, /is_active|expires_in_days|admin|owner/);

const failureType = matchDeclaration(
  types,
  /export type TeamsRedeemWorkspaceShareLinkFailureType =/
);
for (const failure of ["share_link_not_found_or_exhausted", "validation", "unknown"]) {
  assert.match(failureType, new RegExp(failure), `failure type includes ${failure}`);
}
assert.doesNotMatch(
  failureType,
  /TeamsAccountAuthFailureType|workspace_scope_mismatch|share_guest_workspace_forbidden|admin_role_required|workspace_not_found|"share_link_not_found"|auth_missing|token_expired/
);

const redeemWorkspaceShareLink = matchMethodBlock(
  teamsApi,
  /  redeemWorkspaceShareLink\(\n\s+workspaceId: string,\n\s+shareLinkToken: string,\n\s+idempotencyKey\?: string \| null,\n\s+signal\?: AbortSignal\n\s+\): Promise<ApiResult<TeamsRedeemShareLinkResponse>> \{/
);
assert.match(redeemWorkspaceShareLink, /mergeValidationResults\(/);
assert.match(redeemWorkspaceShareLink, /validateWorkspaceIdInput\(workspaceId\)/);
assert.match(redeemWorkspaceShareLink, /validateShareLinkTokenInput\(shareLinkToken\)/);
assert.match(redeemWorkspaceShareLink, /validateShareLinkIdempotencyKeyInput\(idempotencyKey\)/);
assert.match(
  redeemWorkspaceShareLink,
  /validationFailure<TeamsRedeemShareLinkResponse>\(validation\.errors\)/
);
assert.match(redeemWorkspaceShareLink, /const headers = new Headers\(\)/);
assert.match(redeemWorkspaceShareLink, /normalizeOptionalHeaderValue\(idempotencyKey\)/);
assert.match(
  redeemWorkspaceShareLink,
  /headers\.set\("Idempotency-Key", normalizedIdempotencyKey\)/
);
assert.match(
  redeemWorkspaceShareLink,
  /`\$\{TEAMS_BASE\}\/workspaces\/\$\{encodeURIComponent\(workspaceId\)\}\/share-links\/\$\{encodeURIComponent\(shareLinkToken\)\}\/redeem`/
);
assert.match(redeemWorkspaceShareLink, /method: "POST"/);
assert.match(redeemWorkspaceShareLink, /headers,/);
assert.match(redeemWorkspaceShareLink, /signal,/);
assert.match(redeemWorkspaceShareLink, /expectedStatuses: \[200\]/);
assert.doesNotMatch(
  redeemWorkspaceShareLink,
  /body:|token:|auth:|TeamsRedeemShareLinkRequest|validateRedeemShareLinkInput|method: "GET"|method: "DELETE"|method: "PATCH"|expectedStatuses: \[201\]|expectedStatuses: \[204\]/
);

const classifier = matchMethodBlock(
  teamsApi,
  /  classifyRedeemWorkspaceShareLinkFailure\(\n\s+failure: ApiFailure\n\s+\): TeamsRedeemWorkspaceShareLinkFailureType \{/
);
assert.match(classifier, /return "share_link_not_found_or_exhausted"/);
assert.match(classifier, /failure\.meta\.status === 422/);
assert.match(classifier, /return "validation"/);
assert.match(classifier, /return "unknown"/);
assert.doesNotMatch(
  classifier,
  /classifyTeamsAccountAuthFailure|accountAuthFailure|workspace_scope_mismatch|share_guest_workspace_forbidden|admin_role_required|workspace_not_found|"share_link_not_found"/
);

const workspaceValidator = matchBlock(
  teamsApi,
  /function validateWorkspaceIdInput\(workspaceId: string\): ValidationResult \{/
);
assert.match(workspaceValidator, /workspace_id is required/);
assert.match(workspaceValidator, /workspace_id must be a UUID/);

const tokenValidator = matchBlock(
  teamsApi,
  /function validateShareLinkTokenInput\(shareLinkToken: string\): ValidationResult \{/
);
assert.match(tokenValidator, /token is required/);
assert.doesNotMatch(tokenValidator, /UUID_PATTERN|workspace_id|target_user_id|email/);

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
  packageJson.scripts["test:teams-redeem-workspace-share-link"],
  "package includes route contract script"
);
assert.ok(packageJson.scripts["test:teams"], "package includes aggregate teams contract script");
assert.ok(
  packageJson.scripts["test:teams"].includes("npm run test:teams-redeem-workspace-share-link"),
  "aggregate teams script runs redeem workspace share link contract"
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
