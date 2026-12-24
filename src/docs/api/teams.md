# Teams Documentation

## Overview

The Teams domain owns workspace identity, workspace lifecycle, membership, invitations, role management, workspace subdomains, share links, and realtime workspace notifications. The frontend uses this domain to choose or create workspaces, manage members and access boundaries, resolve workspace URLs, issue/revoke guest share links, and subscribe to workspace events.

Teams routes are strict about credential scope: account-level routes require account-scoped interactive access tokens, workspace routes require credentials scoped to the target workspace, public share-link redemption routes use the share-link token itself, and WebSocket streams use a token query parameter. Mutations that affect ownership, membership, workspace deletion, or share-link secrets are guarded by current role checks and documented side effects; frontend code must treat returned share-link tokens and guest-session tokens as bearer secrets.

### Base URL

```
/api/v1/teams
```

### Authentication

Most routes require `Authorization: Bearer <token>`. Route sections state whether the accepted token must be an account-scoped access token, workspace-scoped access token, workspace-scoped API key, or share-link guest session. Public share-link redemption routes are the exception: the share-link token in the URL is the bearer credential and those route sections explicitly say that no `Authorization` header is required.

### Headers

| Header | Required | Description |
| --- | --- | --- |
| `Authorization` | Route-specific | `Bearer <token>` for authenticated Teams routes. Omit for public share-link redemption routes. |
| `Content-Type` | Yes (JSON body mutations) | `application/json` when sending a request body. |
| `Idempotency-Key` | Route-specific | Optional retry key for workspace creation and share-link redemption. Route sections document exact behavior. |

### Error Codes

Every Teams refusal other than request validation carries a stable `code` from the published `TeamErrorResponse` set, in the standard error envelope (`code`, `error`, `detail.code`, `detail.message`, `request_id`). Workspace-role refusals return `code: "INSUFFICIENT_ROLE"` (see [Role refusals](#role-refusals)). Branch on `code`; the `message` is display text.

| Shape | HTTP | When |
| --- | --- | --- |
| Validation `detail[]` | `422` | Path, header, or JSON body validation failed before route logic ran. Examples include invalid UUID path parameters, over-length headers, invalid role enum values, invalid email shape, or body fields outside documented bounds. |
| `INSUFFICIENT_ROLE` | `403` | The caller's workspace role is too low, the caller is not a member, or a share-link guest tried something above viewer. See [Role refusals](#role-refusals). |
| Coded `403` | `403` | Every other `403`. See [Coded 403s](#coded-403s). |
| Coded envelope with `detail.code` | `400`, `401`, `404`, `409`, `429`, `503` | Most route failures, including wrong credential scope, missing/invalid tokens, inactive workspace, exhausted share link, member-limit enforcement, subdomain conflict, rate limits, or temporary dependency failure. See each route for its codes. |
| No body | `204` | Successful delete/leave/revoke operations that intentionally return no JSON body. |
| WebSocket close code | `4001`, `4003`, `1008` | WebSocket handshake or lifecycle failures. The WebSocket route section documents reconnect behavior for each close code. |

### Role refusals

Every route in teams, connections, schema, tables, backups and migrations that refuses a request because of the caller's workspace role answers with the same body:

```json
{
  "error": "Requires editor role.",
  "code": "INSUFFICIENT_ROLE",
  "detail": {
    "code": "INSUFFICIENT_ROLE",
    "message": "Requires editor role.",
    "required_role": "editor",
    "current_role": "viewer",
    "allowed_roles": ["owner", "admin", "editor"]
  },
  "request_id": "6c1f..."
}
```

| Field | Notes |
| --- | --- |
| `code` | Always `INSUFFICIENT_ROLE`. Branch on this, not on the message, to tell a role refusal apart from other `403`s such as plan limits (`ENTITLEMENT_EXCEEDED`), read-only connections (`READ_ONLY_CONNECTION`), API key scope (`API_KEY_SCOPE_INSUFFICIENT`) or impersonation (`IMPERSONATION_READ_ONLY`). |
| `detail.required_role` | Lowest role that may perform the action: `owner`, `admin`, `editor` or `viewer`. For actions on another member or invite it is the lowest role that outranks that member or role. `null` when no role may do it, such as managing an owner. |
| `detail.current_role` | The caller's role in this workspace, or `null` when the caller holds no access to this area. Share-link guests report `viewer`, except in backups: guests cannot use backups at all, even routes that need only `viewer`, so there they report `null` with the message "Share-link guests cannot use backups." |
| `detail.allowed_roles` | Every role that may perform the action, highest first; empty when none may. For most routes it is `required_role` and every role above it. A governance policy may allow a set with gaps (migration force-apply can allow `owner` and `editor` but not `admin`), so to decide whether a role can act, check membership in this list rather than comparing ranks with `required_role`. |

The body is published in `openapi.json` as `InsufficientRoleErrorResponse` (with `InsufficientRoleDetail`), declared as the `403` response of every route that can refuse on role, so generated clients get the typed fields. Every field is required; the two roles are the `owner | admin | editor | viewer` enum or `null`. Other `403` causes on the same route keep the same envelope with their own `code`, so narrow on `code === "INSUFFICIENT_ROLE"` before reading the roles. Migrations routes return the same body.

### Coded 403s

Every `403` the API returns carries a `code`, in every domain. A role refusal is `INSUFFICIENT_ROLE` (above); every other cause uses this body:

```json
{
  "error": "Selected tables exceed the workspace plan limit.",
  "code": "ENTITLEMENT_EXCEEDED",
  "detail": {
    "code": "ENTITLEMENT_EXCEEDED",
    "message": "Selected tables exceed the workspace plan limit."
  },
  "request_id": "6c1f..."
}
```

It is published in `openapi.json` as `ForbiddenErrorResponse` (with `ForbiddenDetail` and the closed `ForbiddenCode` enum). Every authenticated route, and `POST /auth/login` and `POST /auth/refresh`, declares its `403` as `InsufficientRoleErrorResponse | ForbiddenErrorResponse`: narrow on `code`. Show `detail.message` to the user; branch only on `code`.

| Code | When |
| --- | --- |
| `ENTITLEMENT_EXCEEDED` | A plan limit: workspace slots (`POST /teams/workspaces`), subdomains below Team tier, the member limit when inviting, 24/7 keep-alive when the workspace plan has `limits.can_keep_alive = false` (connection create and update), the table limit (schema create table), backup scheduling, and the backup restore and rewind ceilings. |
| `SHARE_GUEST_FORBIDDEN` | A share-link guest called a route guests cannot use and that has no role check: test, create, ping or refresh a connection; the workspace summary; leaving a workspace; account operations; change password, change email, logout. |
| `WORKSPACE_SCOPE_MISMATCH` | The token or API key is scoped to a different workspace than the one in the path. |
| `ACCOUNT_TOKEN_REQUIRED` | An account-level route (list or create workspaces, accept an invite) was called with an API key or a workspace-scoped token. Use the account access token. |
| `WORKSPACE_CONTEXT_REQUIRED` | The route needs a workspace-scoped credential and the caller has none. |
| `IMPORT_SESSION_MISMATCH` | A table import chunk or completion named a session that belongs to another import. |
| `RESOURCE_SCOPE_VIOLATION` | A migration record outside the requested connection or workspace was found. A server-side invariant; report it. |
| `READ_ONLY_CONNECTION` | The connected database role cannot write: a standby, a read-only session default, or no write privileges. Schema changes also return it when the role can change rows but cannot create objects in the connection's schema. `detail` adds `hint`, `current_role` and `missing_privileges`. Not fixed by retrying. |
| `ACCESS_UNVERIFIED` | Write access to the database could not be verified yet. Same `detail` fields as `READ_ONLY_CONNECTION`. Retryable: the check is repeated automatically, and on refresh. |
| `MISSING_GRANT` | The database refused a write for lack of a grant. `message` is the database's own text. |
| `RLS_VIOLATION` | A row-level security policy rejected the write. A different fix from `MISSING_GRANT`. |
| `INSUFFICIENT_PRIVILEGES` | The database role lacks the DDL privilege the operation needs. |
| `API_KEY_SCOPE_INSUFFICIENT` | The API key's scope (`read`, `write`, `admin`) is below what the route needs. |
| `IMPERSONATION_READ_ONLY` | An admin impersonation session tried a write. |
| `SUBDOMAIN_LOCKED` | The workspace already has a subdomain. |
| `ACCOUNT_NOT_VERIFIED` | Any route called with an API key by an account that is not verified. (Login no longer returns it: an unverified account that proves the password gets the generic `401 INVALID_CREDENTIALS`.) |
| `ACCOUNT_PENDING_VERIFICATION` | No longer returned by login: a pending registration that proves the password gets the generic `401 INVALID_CREDENTIALS`, same as a wrong password. Kept in the closed set for history. |
| `ACCOUNT_INACTIVE` | Login to a deactivated account. |
| `ACCOUNT_RESTRICTED` | The account is flagged, so a feature is turned off for it (AI query explanations). |
| `SUPERADMIN_REQUIRED` | An admin or support staff route was called by someone who is not a superadmin in a signed-in session — including a superadmin API key or an impersonation session, which are both refused. |
| `CONNECTION_NOT_IN_WORKSPACE` | An AI route named a connection the active workspace does not own. |
| `QUERY_NOT_OWNED` | Cancelling a query someone else started. |
| `CANNOT_RECOVER_SUPERADMIN`, `SELF_RECOVERY`, `SELF_APPROVAL`, `CODE_INVALID` | Support refusals: recovering a superadmin account, opening or approving your own recovery, and a wrong support access code (`429` `TOO_MANY_ATTEMPTS` once attempts run out). |
| `payment_instrument_access_denied`, `operator_required`, `billing_account_inactive` | Billing refusals. Billing keeps its published lowercase codes, and its `detail` adds `meta`; see `billing.md`. |
| `FORBIDDEN` | Fallback for a refusal with no specific code. None is raised today. |

`tests/test_coded_403s.py` fails if any `403` in `domains/` or `core/` is raised without a code, uses a code missing from `ForbiddenCode`, or if an authenticated route does not declare the typed `403`. To find error responses that still return a bare message, run `python scripts/find_uncoded_http_errors.py`. It reads `HTTPException` and `JSONResponse` calls in `domains/`, `core/`, `shared/`, `workers/` and `main.py`, follows a status or body held in a local variable to its assignment, checks both branches of `a if c else b`, and reads bodies built by helpers in the same file. Pass `--status 403` or `--status 403,409` to narrow it and paths to scope it. A body that comes from a parameter, another module, a `.model_dump()` or a `{**spread}` cannot be read statically: `--include-unknown` lists those for a person to check. It exits 1 when it finds any, and `tests/test_coded_403s.py` runs it over the codebase for `403`.

---

## GET /workspaces

List the active workspaces available to the authenticated interactive account session. This route powers the frontend workspace picker/account shell; it is not a CLI/API-key discovery route.

### Backend behavior

- Requires `Authorization: Bearer <access_token>` with an interactive account-scoped JWT access token (`workspace_id: null`).
- Rejects Calyphant API keys even when the key is valid, because API keys are workspace-scoped machine credentials and must not enumerate all workspaces for the owning account.
- Rejects workspace-scoped JWT access tokens because a selected-workspace session must not cross back into account-level workspace discovery.
- Rejects share-link guest sessions because share-link guests are synthetic viewers for one workspace, not account users.
- Does not accept a request body, query parameters, or path parameters.
- Reads active workspace memberships for the authenticated user and excludes inactive workspaces.
- Returns workspaces sorted newest first by workspace `created_at`.
- Does not mutate user state, workspace state, membership state, auth versions, API keys, or notification state.

### Request

No request body.

### Response

Status: `200`

```json
{
  "workspaces": [
    {
      "id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
      "name": "Acme Production",
      "slug": "acme-production",
      "subdomain": "acme",
      "billing_tier": "team",
      "role": "owner",
      "created_at": "2026-06-01T12:00:00+00:00"
    }
  ]
}
```

Empty result:

```json
{
  "workspaces": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspaces` | array | Active workspaces where the authenticated account user is a member. |
| `workspaces[].id` | UUID string | Workspace identifier used by workspace-scoped routes and token refresh. |
| `workspaces[].name` | string | Workspace display name. |
| `workspaces[].slug` | string | Stable workspace slug. |
| `workspaces[].subdomain` | string or `null` | Workspace subdomain when allocated. |
| `workspaces[].billing_tier` | string | Current workspace billing tier. |
| `workspaces[].role` | string | Authenticated user's workspace role: `owner`, `admin`, `editor`, or `viewer`. |
| `workspaces[].created_at` | ISO 8601 datetime string | Workspace creation time. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | The bearer credential is a valid interactive account-scoped access token for an active account; returns matching active workspaces, possibly an empty array. |
| `401` | The authorization header is missing, the JWT is expired/invalid/revoked, the token type is not `access`, or the account is inactive/deleted/unverified. |
| `403` | The bearer credential is a valid API key, workspace-scoped JWT, or share-link guest session, but this route requires an interactive account-scoped access token. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `401` | `"Authorization header missing."` | No bearer credential was provided. |
| `401` | `"Token has expired."` | The JWT `exp` has passed. |
| `401` | `"Invalid token."` | The JWT cannot be decoded or verified. |
| `401` | `"Invalid token type. Use an access token."` | A non-access JWT, such as a refresh token, is sent to this route. |
| `401` | `"User is no longer active."` | JWT state validation finds an inactive, deleted, unverified, or missing account. |
| `401` | `"Token has been revoked."` | The account auth version no longer matches the JWT. |
| `401` | `"Invalid or expired API key."` | A `caly_` API key is invalid, inactive, expired, or no longer tied to active workspace membership. |
| `401` | `"Invalid or expired share guest session."` | The bearer credential falls through to share-link authentication but does not validate. |
| `403` | `"Interactive account access token required for workspace listing."` | A valid API key or workspace-scoped JWT attempts to list account workspaces. |
| `403` | `"Share-link guests cannot perform account operations."` | A valid share-link guest session attempts to list account workspaces. |
| `503` | `"Database not ready."` | JWT state validation, share-link or API-key authentication runs before the auth database session factory is ready. |

### Frontend intent

- Use this route after login with an interactive account-scoped access token to populate workspace selection.
- Do not call this route with Calyphant API keys. API keys are already bound to one workspace and are reserved for CLI/machine workflows.
- On `403` with `"Interactive account access token required for workspace listing."`, replace the credential with an account-scoped interactive access token before retrying; do not retry with the same API key or selected-workspace token.
- After the user selects a workspace, request a workspace-scoped token through Auth refresh before calling workspace-scoped routes.

---

## POST /workspaces

Create a new workspace for the authenticated interactive account user and make that user the workspace owner. This is an account-level workspace-management route, not a workspace-scoped API-key/CLI route.

### Backend behavior

- Requires `Authorization: Bearer <access_token>` with an interactive account-scoped JWT access token (`workspace_id: null`).
- Rejects Calyphant API keys even when the key is valid, because API keys are workspace-scoped machine credentials and must not create new account workspaces.
- Rejects workspace-scoped JWT access tokens because workspace creation is an account-level action, not a selected-workspace action.
- Rejects share-link guest sessions because share-link guests are synthetic viewers for one workspace, not account users.
- Requires a JSON body with `name`.
- Enforces the caller's purchased workspace-slot entitlement before creating anything: computes `active_owned_workspace_count` (active workspaces where the caller currently holds the `owner` role) and rejects with `403` when that count is already at or above the caller's `workspace_slots_total`. No workspace or membership row is created when this check fails. See the Billing domain's `GET /workspace-slots` for how the frontend can read this same count ahead of time.
- Creates one active workspace with `billing_tier` defaulting to `explorer`, no subdomain, and the authenticated user as `created_by`.
- Creates the initial workspace membership for the authenticated user with role `owner` in the same service flow.
- Commits the workspace and owner membership before returning `201`.
- Accepts an optional `Idempotency-Key` header (max 160 characters; blank or whitespace-only values are treated as omitted). The key is scoped to the caller. The first request with a key creates the workspace and remembers the key for 24 hours; a retry with the same key and the same `name` returns the original `201` body and creates nothing, even if the first create used the caller's last workspace slot. Keys are deleted after 24 hours, so a retry later than that creates a new workspace. Without a key every request creates a workspace.
- A key reused with a different `name` returns `409` with `code: "IDEMPOTENCY_KEY_REUSED"` and creates nothing.
- Concurrent requests with one key create one workspace; the others receive the same response.
- Does not create invites, share links, API keys, notifications, billing subscriptions, or workspace-scoped JWTs.

### Request

Headers:

| Header | Required | Notes |
| --- | --- | --- |
| `Idempotency-Key` | No | Retry key, max 160 characters. Send the same value when retrying a create whose outcome is unknown (timeout, dropped connection). Use a fresh value for each new workspace. |

Body:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | 1–120 characters | Workspace display name. The backend uses it to generate a unique slug by lowercasing, replacing non-word characters with `-`, trimming leading/trailing `-`, truncating the slug base to 100 characters, and appending a random hex suffix. |

```json
{
  "name": "Acme Production"
}
```

### Response

Status: `201`

```json
{
  "id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "name": "Acme Production",
  "slug": "acme-production-a1b2c3d4",
  "subdomain": null,
  "billing_tier": "explorer"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | New workspace identifier. |
| `name` | string | Persisted workspace display name. |
| `slug` | string | Backend-generated unique workspace slug. |
| `subdomain` | string or `null` | `null` on creation. Eligible owners can allocate or change routing state after the workspace is on `team`, `business`, or `enterprise` billing by calling `PATCH /workspaces/{workspace_id}/subdomain`; `GET /workspaces/{workspace_id}/resolve` is read-only. |
| `billing_tier` | string | Starts as `explorer` unless backend defaults change. |

### Status Codes

| Code | When |
| --- | --- |
| `201` | The bearer credential is a valid interactive account-scoped access token, request body is valid, and the workspace plus owner membership were committed. |
| `401` | The authorization header is missing, the JWT is expired/invalid/revoked, the token type is not `access`, or the account is inactive/deleted/unverified. |
| `403` | The bearer credential is a valid API key, workspace-scoped JWT, or share-link guest session, but this route requires an interactive account-scoped access token. |
| `403` | The caller has reached their purchased workspace-slot limit (`active_owned_workspace_count >= workspace_slots_total`). |
| `409` | `Idempotency-Key` was already used to create a workspace with a different `name` (`code: "IDEMPOTENCY_KEY_REUSED"`). |
| `422` | Request body validation fails, including missing `name`, non-string `name`, empty `name`, or `name` longer than 120 characters, or `Idempotency-Key` is longer than 160 characters. |
| `500` | Workspace persistence fails unexpectedly, or slug uniqueness collides unexpectedly. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `401` | `"Authorization header missing."` | No bearer credential was provided. |
| `401` | `"Token has expired."` | The JWT `exp` has passed. |
| `401` | `"Invalid token."` | The JWT cannot be decoded or verified. |
| `401` | `"Invalid token type. Use an access token."` | A non-access JWT, such as a refresh token, is sent to this route. |
| `401` | `"User is no longer active."` | JWT state validation finds an inactive, deleted, unverified, or missing account. |
| `401` | `"Token has been revoked."` | The account auth version no longer matches the JWT. |
| `401` | `"Invalid or expired API key."` | A `caly_` API key is invalid, inactive, expired, or no longer tied to active workspace membership. |
| `401` | `"Invalid or expired share guest session."` | The bearer credential falls through to share-link authentication but does not validate. |
| `403` | `"Interactive account access token required for workspace creation."` | A valid API key or workspace-scoped JWT attempts to create a workspace. |
| `403` | `"Share-link guests cannot perform account operations."` | A valid share-link guest session attempts to create a workspace. |
| `409` | `{"code": "IDEMPOTENCY_KEY_REUSED", "message": "This Idempotency-Key was already used to create a different workspace."}` | The key created a workspace with a different `name` within the last 24 hours. |
| `403` | `"Workspace slot limit reached (X/Y). Purchase an additional workspace slot to create more workspaces."` | Caller already owns `workspace_slots_total` active workspaces; `X` is `active_owned_workspace_count` and `Y` is `workspace_slots_total` at the time of the request. |
| `422` | FastAPI validation error array | Body shape or `name` validation fails. |
| `503` | `"Database not ready."` | JWT state validation, share-link or API-key authentication runs before the auth database session factory is ready. |

### Frontend intent

- Call this route only from an authenticated interactive account session using an account-scoped access token.
- Do not call this route with Calyphant API keys or workspace-scoped access tokens. API keys and selected-workspace tokens are already bound to one workspace and are reserved for workspace-scoped workflows.
- Trim or validate the workspace name client-side for UX, but rely on backend validation as source of truth.
- On `403` with the slot-limit detail, do not retry creation; route the user to the billing workspace-slot purchase flow instead.
- On `201`, add the returned workspace to the workspace picker immediately or refetch `GET /workspaces`.
- The response does not include a workspace-scoped access token; request one through Auth refresh before calling routes that require a selected workspace.

---

## GET /workspaces/by-slug/{slug}

Resolve a workspace URL slug to its workspace. Only the key at the end of the slug identifies the workspace. The name text in front of it is cosmetic.

### Backend behavior

- Requires an interactive account access token that is not scoped to a workspace, the same credential `GET /workspaces` requires.
- A slug looks like `acme-data-a1b2c3d4`: name text, a hyphen, then an 8 character lowercase hex key. The backend reads the key and ignores the name text.
- Right key with an old or wrong name text resolves, and `canonical` is `false` so the frontend can redirect to `slug`.
- Right name text with a wrong key does not resolve.
- Only workspaces the caller is an active member of, and that are active, can resolve. A missing key, a key that belongs to someone else's workspace, a malformed slug and a wrong key all return the same `404`, so the route cannot be used to find out whether a workspace exists.
- Finding the workspace grants no access. Every workspace route still checks membership and role.
- Uses the `ix_workspaces_slug_key` index on the last 8 characters of the slug.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `slug` | string | Yes | The slug from a workspace URL, for example `acme-data-a1b2c3d4`. Not validated beyond its trailing key. |

### Response

Status: `200`

```json
{
  "id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "name": "Acme Data",
  "slug": "acme-data-a1b2c3d4",
  "canonical": true,
  "subdomain": "acme",
  "billing_tier": "team",
  "role": "admin"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Workspace id. Use it for every other workspace route. |
| `name` | string | Current display name. |
| `slug` | string | Current canonical slug. |
| `canonical` | boolean | `true` when the requested slug equals `slug`. `false` means the URL is stale and should be replaced with `slug`. |
| `subdomain` | string or `null` | Current subdomain, `null` below Team tier or when none was allocated. |
| `billing_tier` | string | Workspace billing tier. |
| `role` | string | The caller's role in the workspace. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | The key matches an active workspace the caller belongs to. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive, or otherwise fails shared auth. |
| `403` | Credential is a workspace-scoped token, an API key or a share-link guest. |
| `404` | No active workspace with this key that the caller belongs to. The body is always `"Workspace not found."`. |
| `422` | Never from the slug itself; a malformed slug is a `404`. |
| `503` | JWT authentication cannot validate current auth state because the database is not ready. |

### Frontend intent

- Call this when a page loads a URL such as `/w/{slug}`, then use `id` for all later requests.
- When `canonical` is `false`, replace the address bar with `slug` without reloading.
- On `404`, show a "workspace not found" page. Do not tell the user whether the workspace exists.

---

## GET /workspaces/by-subdomain/{label}

Resolve the subdomain a browser is on, such as `acme` from `acme.<app domain>`, to its workspace. This is the call a Sentry-style subdomain app makes on load.

### Backend behavior

- Requires an interactive account access token that is not scoped to a workspace, the same credential `GET /workspaces` requires. A browser with no session gets `401` and should go to login first, then call this.
- The label is lower-cased. A label that is not a valid DNS label (letters, digits and hyphens, 1 to 48 characters, no leading or trailing hyphen) or is reserved returns `404`.
- Only an active workspace the caller belongs to resolves. An unknown label, someone else's label and an invalid label all return the same `404`, so the route cannot be used to find out which subdomains are taken.
- Finding the workspace grants no access. Every workspace route still checks membership and role.
- This route does not create DNS. The hostname must already reach the frontend; see Frontend intent.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `label` | string | Yes | The first DNS label of the host, for example `acme`. |

### Response

Status: `200`

```json
{
  "id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "name": "Acme Data",
  "slug": "acme-data-a1b2c3d4",
  "subdomain": "acme",
  "billing_tier": "team",
  "role": "admin"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Workspace id. Use it for every other workspace route. |
| `name` | string | Current display name. |
| `slug` | string | Current canonical slug. |
| `subdomain` | string | The stored label. |
| `billing_tier` | string | Workspace billing tier. |
| `role` | string | The caller's role in the workspace. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | The label belongs to an active workspace the caller is in. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive, or otherwise fails shared auth. |
| `403` | Credential is a workspace-scoped token, an API key or a share-link guest. |
| `404` | No such workspace for this caller. The body is always `"Workspace not found."`. |
| `503` | JWT authentication cannot validate current auth state because the database is not ready. |

### Frontend intent

Subdomains need setup outside this API. Calyphant never writes DNS.

1. In the DNS zone, add one wildcard record, `*.<app domain>`, pointing at the frontend host (in Cloudflare, a proxied `CNAME` or the Pages custom domain `*.<app domain>`). Add it once; no per-workspace record is created.
2. On load, read the first label of `location.hostname`. If it is the bare app host or `www`, show the normal app. Otherwise call this route with the label.
3. On `401`, send the user to login on the main host and come back. On `404`, show "workspace not found" and offer the main app.
4. Use the returned `id` for all later calls, and the session issued for that workspace.

Subdomains exist only on Team tier and above. Allocation and changes are covered by `PATCH /workspaces/{workspace_id}/subdomain`.

---

## PATCH /workspaces/{workspace_id}

Rename a workspace. The slug's name text follows the new name. The slug key and the subdomain never change.

### Backend behavior

- Requires admin or owner role on the requested workspace, and a token scoped to that workspace.
- Trims the name and rejects a blank one.
- Rebuilds the slug as the new name text plus the existing 8 character key, so `acme-data-a1b2c3d4` becomes `new-name-a1b2c3d4`. Old links keep resolving through `GET /workspaces/by-slug/{slug}`, which reports them as not canonical.
- A name with no usable characters falls back to `workspace` for the slug text.
- The subdomain is not touched. It is a separate, globally unique label changed only by `PATCH /workspaces/{workspace_id}/subdomain`.
- Renaming to the current name changes nothing and returns `changed: false`.
- Broadcasts `workspace_updated` to the workspace socket after the commit. The event carries ids only, so the frontend refetches.
- Writes a `workspace.renamed` log line with the actor and the old and new name lengths, not the names.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Must match the credential's workspace scope. |

Body:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | 1 to 120 characters, not blank after trimming | New display name. |

```json
{
  "name": "Acme Studio"
}
```

### Response

Status: `200`

```json
{
  "id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "name": "Acme Studio",
  "slug": "acme-studio-a1b2c3d4",
  "subdomain": "acme",
  "changed": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Workspace id. |
| `name` | string | Stored name after trimming. |
| `slug` | string | New canonical slug. Replace the address bar with it. |
| `subdomain` | string or `null` | Unchanged. |
| `changed` | boolean | `false` when the name was already this value. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | The rename committed, or the name was already this value. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive, or otherwise fails shared auth. |
| `403` | Credential is not scoped to this workspace, is a share-link guest, or the caller is not an active admin or owner. |
| `404` | Workspace does not exist or is inactive. |
| `409` | The database rejected the new slug. Retry. |
| `422` | `name` is missing, empty, blank, longer than 120 characters, or `workspace_id` is not a UUID. |
| `503` | JWT authentication cannot validate current auth state because the database is not ready. |

### Frontend intent

- Show the rename action to admins and owners only.
- Use the returned `slug` to update the URL. Old URLs still work.
- Tell the user the subdomain does not change with the name and is edited separately.
- Other open tabs get `workspace_updated` and should refetch the workspace.

---

## GET /workspaces/{workspace_id}/resolve

Read the workspace's current subdomain routing target. This route is pure read: it never allocates, changes, or commits a subdomain.

### Backend behavior

- Requires viewer access to the requested workspace.
- Accepts interactive workspace-scoped access tokens, workspace-scoped API keys, and share-link guest sessions only when the credential is scoped to `workspace_id`.
- Rejects account-scoped tokens and credentials scoped to another workspace.
- Does not accept a request body or query parameters.
- Does not mutate workspace state, allocate a subdomain, commit a transaction, emit events, or create audit/notification records.
- Returns `subdomain: null` and `redirect_url: null` when no subdomain is currently assigned.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Workspace to resolve. Must match the credential's workspace scope. |

### Response

Status: `200`

Assigned subdomain:

```json
{
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "subdomain": "acme",
  "redirect_url": "https://acme.app.calyphant.example"
}
```

No assigned subdomain:

```json
{
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "subdomain": null,
  "redirect_url": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Requested workspace identifier. |
| `subdomain` | string or `null` | Current persisted workspace subdomain. `null` means no subdomain has been allocated or set. |
| `redirect_url` | string or `null` | HTTPS URL built from the current subdomain and app base URL. `null` when `subdomain` is `null`. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Credential has viewer access to the requested active workspace. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive/unverified, or otherwise fails shared auth. |
| `403` | Credential is valid but not scoped to this workspace, has no active membership, or lacks viewer access. |
| `404` | Workspace does not exist or is inactive after authorization succeeds. |
| `422` | `workspace_id` is not a valid UUID. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped token or credential scoped to another workspace. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest tries to resolve a different workspace scope. |
| `403` | `"Not a member of this active workspace."` | Account/API-key user is not an active member of the requested workspace. |
| `404` | `"Workspace not found."` | Workspace is missing or inactive after access validation. |
| `422` | FastAPI validation error array | `workspace_id` is not a UUID. |

### Frontend intent

- Use this route to read the current routing target only.
- Treat `redirect_url: null` as "no subdomain is currently available"; do not infer failure.
- If the user is an owner and wants to allocate or change a subdomain, call `PATCH /workspaces/{workspace_id}/subdomain`.
- Share-link and API-key clients must not expect this route to create routing state.

---

## PATCH /workspaces/{workspace_id}/subdomain

Set or auto-allocate the workspace subdomain. This is the only Teams route that mutates workspace subdomain routing state.

### Backend behavior

- Requires owner role on the requested workspace.
- Requires the workspace billing tier to be `team`, `business`, or `enterprise`.
- A workspace that already has a subdomain cannot change it here: the route returns `403` with `detail.code = "SUBDOMAIN_LOCKED"`. Support changes it through `PATCH /admin/workspaces/{id}/subdomain`. The owner sets it once because links to the old label would break.
- Accepts `subdomain: null` to auto-allocate a DNS-safe subdomain from the workspace name; names that sanitize below 3 characters fall back to `workspace` before collision handling.
- Accepts `subdomain: string` to set a caller-provided subdomain only when the sanitized label remains valid.
- Sanitization lowercases, replaces non-`a-z0-9-` characters with `-`, collapses repeated hyphens, trims edge hyphens, and guarantees the persisted label is 3–48 characters, intentionally below the DNS 63-character label ceiling.
- Auto-allocation checks existing workspace subdomains and appends a numeric suffix on collision while preserving the 3–48 character product invariant. Billing tier upgrades use the same allocator when a newly upgraded workspace has no subdomain yet.
- Rejects reserved labels such as `www`, `api`, `admin`, `login`, `status` and `calyphant` with `422`, and auto-allocation skips them, so a workspace cannot take a host that looks like the product itself.
- Commits the selected subdomain before returning.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Workspace whose subdomain will be set or allocated. Must match the credential's workspace scope. |

### Request

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `subdomain` | string or `null` | No | String values must be 3–48 characters before backend sanitization, and the sanitized label must still be 3–48 characters. | `null` or omitted means auto-allocate from workspace name. A string means set a custom subdomain after sanitization. |

Auto-allocate:

```json
{
  "subdomain": null
}
```

Set custom subdomain:

```json
{
  "subdomain": "acme-prod"
}
```

### Response

Status: `200`

```json
{
  "updated": true,
  "subdomain": "acme-prod"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `updated` | boolean | Always `true` when the mutation commits. |
| `subdomain` | string | Persisted DNS-safe workspace subdomain. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Owner credential is valid, workspace is active and eligible, and subdomain update commits. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive, or otherwise fails shared auth. |
| `403` | Credential is not scoped to this workspace, is not an active owner, is a share-link guest, workspace tier does not allow subdomains, or the workspace already has a subdomain (`SUBDOMAIN_LOCKED`). |
| `404` | Workspace does not exist or is inactive after owner validation succeeds. |
| `409` | Database rejects the selected subdomain, usually because a concurrent request took the same unique subdomain. |
| `422` | `workspace_id` is not a valid UUID, `subdomain` is not `null` and fails raw string validation, the sanitized custom label is shorter than 3 characters, or the label is reserved. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped token or credential scoped to another workspace. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts this owner-only mutation. |
| `403` | `"Not a member of this active workspace."` | User is not an active member of this workspace. |
| `403` | `"Requires owner role."` | User is a member but not owner. |
| `403` | `"Subdomains are available on Team tier and above."` | Workspace tier is below subdomain eligibility. |
| `403` | `{"code": "SUBDOMAIN_LOCKED", "message": "..."}` | The workspace already has a subdomain. Show "contact support to change it". |
| `404` | `"Workspace not found."` | Workspace is missing or inactive after access validation. |
| `409` | String starting with `"Subdomain unavailable:"` | Persistence rejected the subdomain. |
| `422` | FastAPI validation error array, or `"Subdomain must contain at least 3 valid characters after sanitization."` | Path/body validation fails, or a custom subdomain sanitizes to an invalid label. |

### Frontend intent

- Show this action only to workspace owners, and only while the workspace has no subdomain. Once one is set, show "contact support to change it" instead.
- Use `{ "subdomain": null }` when the owner chooses automatic allocation.
- Use `GET /workspaces/{workspace_id}/resolve` after mutation if the UI needs the full redirect URL.
- On `409`, prompt the owner to try a different custom subdomain or retry auto-allocation.

---

## GET /workspaces/{workspace_id}/security-policy

Read the current workspace-level security-policy state. Owner-only.

### Request

Path parameters: `workspace_id` (UUID). No query parameters or request body.

### Backend behavior

- Owner-only. Admins and below receive 403.
- Never returns the PEM of the workspace CA bundle — only its SHA-256 fingerprint.

### Response

Status: `200`

```json
{
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "require_verify_full_on_connections": true,
  "require_ca_bundle_pinned": true,
  "ca_bundle_fingerprint": "a1b2c3…"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Echo of the path parameter. |
| `require_verify_full_on_connections` | boolean | Current value. |
| `require_ca_bundle_pinned` | boolean | Current value. |
| `ca_bundle_fingerprint` | string or `null` | SHA-256 hex digest of the pinned workspace CA bundle, or `null` when no override is set. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Owner is valid and the workspace is active. |
| `401` | Auth header missing/expired/invalid. |
| `403` | Not owner, or share-link guest, or not a member of this active workspace. |
| `404` | Workspace does not exist or is inactive. |
| `422` | `workspace_id` is not a valid UUID. |

---

## PATCH /workspaces/{workspace_id}/security-policy

Toggle workspace-level security-policy fields. Each field is an independent hard-enforcement gate applied at the corresponding domain's mutation surfaces — flipping a field affects future writes, not existing state retroactively.

### Backend behavior

- Owner-only. Admins and below receive 403.
- Every field on the body is optional. Fields set to `null` (or omitted) mean "leave as-is." Only fields with an explicit `true`/`false` are considered a change.
- A no-op call (all fields `null` or values already match) returns 200 without committing.
- On every actual field change the endpoint commits and emits a structured log line `workspace.security_policy_updated` with `{workspace_id, actor_id, field, before, after}` for audit trail.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Must match the credential's workspace scope. |

### Request

| Field | Type | Required | Default when omitted | Notes |
| --- | --- | --- | --- | --- |
| `require_verify_full_on_connections` | boolean or `null` | No | Leaves current value unchanged | When `true`, every connection in this workspace must connect with `sslmode=verify-full`. Enables the Layer-3 hard-enforcement gate in the connections domain — see below for the downstream reject code. |
| `require_ca_bundle_pinned` | boolean or `null` | No | Leaves current value unchanged | Stage 3 companion. When `true`, every `verify-full` connection in this workspace must carry a pinned per-connection CA bundle. Removing the bundle from a `verify-full` connection or switching a connection to `verify-full` without a pinned CA is refused (`WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED`). Trust never silently falls back to the OS store. |

```json
{
  "require_verify_full_on_connections": true,
  "require_ca_bundle_pinned": true
}
```

### Response

Status: `200`

```json
{
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "require_verify_full_on_connections": true,
  "require_ca_bundle_pinned": true,
  "ca_bundle_fingerprint": "a1b2c3…",
  "changed_fields": ["require_verify_full_on_connections", "require_ca_bundle_pinned"]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Echo of the path parameter. |
| `require_verify_full_on_connections` | boolean | Current persisted value AFTER the call. |
| `require_ca_bundle_pinned` | boolean | Current persisted value AFTER the call. |
| `ca_bundle_fingerprint` | string or `null` | SHA-256 hex digest of the pinned workspace CA bundle. Echoed unchanged (PATCH does not touch the workspace bundle — use `POST/DELETE /workspaces/{id}/ca-bundle` for that). |
| `changed_fields` | array of strings | Field names that actually changed on this call. Empty on no-op. |

#### Downstream reject code: WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED

Once `require_verify_full_on_connections=true` is committed, any call in the connections domain that would leave the workspace with a non-verify-full sslmode is refused with:

```jsonc
{
  "detail": {
    "code": "WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED",
    "message": "This workspace requires sslmode=verify-full on every connection. Re-submit with ?sslmode=verify-full."
  }
}
```

Surfaces returning this code:

- `POST /api/v1/connections` (create) — see `connections.md`.
- `POST /api/v1/connections/{id}/ssl-mode` (switch) — see `connections.md`.

Existing connections are NOT retroactively re-tested when the policy is enabled — an owner enabling this policy sees the change apply to future writes only. A follow-up sweep (out of v1 scope) would let owners audit existing connections against the new policy.

#### Downstream reject code: WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED

Once `require_ca_bundle_pinned=true` is committed, any call in the connections domain that would leave a `verify-full` connection with no pinned CA bundle is refused with:

```jsonc
{
  "detail": {
    "code": "WORKSPACE_POLICY_CA_BUNDLE_PINNING_REQUIRED",
    "message": "This workspace requires a pinned CA on every verify-full connection. Upload a CA bundle to the connection before switching to verify-full."
  }
}
```

Surfaces returning this code:

- `DELETE /api/v1/connections/{id}/ca-bundle` — refuses to remove a bundle from a `verify-full` connection while pinning is on.
- `POST /api/v1/connections/{id}/ssl-mode` — refuses a switch to `verify-full` when no CA is pinned yet.

Existing connections are NOT retroactively re-verified when the policy is enabled — the enforcement kicks in on future mutations only. Owners flipping this on should first upload CA bundles to every existing `verify-full` connection, or plan to migrate those connections to a weaker sslmode.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Owner is valid, workspace is active, and any changes committed (or no fields changed). |
| `401` | Auth header missing/expired/invalid. |
| `403` | Not owner, or share-link guest, or not a member of this active workspace. |
| `404` | Workspace does not exist or is inactive. |
| `409` | Commit failed at the DB layer (should not happen for a simple boolean flip). |
| `422` | `workspace_id` is not a valid UUID, or the body fails Pydantic validation. |

### Frontend intent

- Show this control only to workspace owners.
- Render as a security-settings toggle labeled "Require sslmode=verify-full on every connection." Include an explanatory tooltip citing the MITM/data-integrity rationale (see `connections.md` § `capabilities.ssl_advisory`).
- On enabling, warn the user that new connections and future SSL-mode switches will refuse anything else — existing connections keep working until they are switched.
- After a successful toggle, refresh any open connection detail views since the `WORKSPACE_POLICY_TLS_VERIFY_FULL_REQUIRED` code now applies to their mutation buttons.

---

## GET /workspaces/{workspace_id}/default-schema

Read the workspace-level PostgreSQL default schema. Viewer minimum — viewers and same-scope share-link guests may call it; only owners can change it via the `PATCH` counterpart.

### Request

Path parameters: `workspace_id` (UUID). No query parameters or request body.

### Response

Status: `200`

```json
{
  "workspace_id": "3f9c2d1a-7b4e-4a5f-9c2d-1a7b4e4a5f9c",
  "default_schema": "analytics"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | string (UUID) | Echo of the path parameter. |
| `default_schema` | string \| null | Workspace default for new connections. `null` when unset (new connections fall back to `"public"`). |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Workspace is active and the caller has at least viewer access. |
| `401` | Auth header missing/expired/invalid. |
| `403` | Share-link guest scoped to another workspace, or not a member of this active workspace. |
| `404` | Workspace does not exist or is inactive. |
| `422` | `workspace_id` is not a valid UUID. |

### Frontend intent

- Use this to pre-fill the schema picker on new-connection forms. A `null` value means `"public"`.

---

## PATCH /workspaces/{workspace_id}/default-schema

Set or clear the workspace-level PostgreSQL default schema. Owner-only. Existing connections are unaffected — this only pre-fills `default_schema` on newly created connections whose caller omits the field. Passing `null` (or omitting the field) clears the preference; new connections then fall back to `"public"`. A value identical to the stored one is a true no-op (no write).

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `default_schema` | string \| null | No | 1–63 chars, `^[a-zA-Z0-9_]+$`; `null`/omitted clears | Empty string, 64+ chars, and dashes/spaces fail validation. |

```json
{
  "default_schema": "analytics"
}
```

### Response

Status: `200`

```json
{
  "workspace_id": "3f9c2d1a-7b4e-4a5f-9c2d-1a7b4e4a5f9c",
  "default_schema": "analytics"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | string (UUID) | Echo of the path parameter. |
| `default_schema` | string \| null | Stored value after the update (`null` when cleared). |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Owner is valid, workspace is active, and the value was stored (or already matched). |
| `401` | Auth header missing/expired/invalid. |
| `403` | Not owner, or share-link guest, or not a member of this active workspace. |
| `404` | Workspace does not exist or is inactive. |
| `409` | Commit failed at the DB layer (generic message; raw error text is deliberately suppressed). |
| `422` | `workspace_id` is not a valid UUID, or the body fails Pydantic validation. |

### Frontend intent

- Show this control only to workspace owners.
- Send `{"default_schema": null}` (or `{}`) to clear back to the `"public"` fallback.

---

## POST /workspaces/{workspace_id}/ca-bundle

Attach or replace the workspace-wide CA bundle (Stage 4). Owner-only.

### Backend behavior

- Owner-only. Admins and below receive 403.
- Validates the PEM parses as one or more X.509 certificates; caps size at 32 KiB.
- Does NOT run a live `test_connection` — a workspace bundle has no single connection to prove against. Operators verify by running `POST /connections/{id}/refresh` on affected connections after upload; the fingerprint on the security-policy view is the ack that persistence succeeded.
- On success: encrypts, stores `ca_bundle_encrypted` + `ca_bundle_fingerprint`, and logs `workspace.ca_bundle_uploaded` with the fingerprint (never the PEM).

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `pem` | string | Yes | PEM text, at most 32 KiB | One or more X.509 certificates. |

```json
{ "pem": "-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\n" }
```

### Response

Status: `200`

```json
{
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "ca_bundle_fingerprint": "a1b2c3…"
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | CA validated and persisted. |
| `403` | Not owner, or share-link guest. |
| `404` | Workspace not found or inactive. |
| `413` | PEM exceeds 32 KiB. |
| `422` | `CA_BUNDLE_INVALID_PEM` (bytes don't parse as X.509). |

---

## DELETE /workspaces/{workspace_id}/ca-bundle

Remove the workspace-wide CA override. Owner-only.

### Request

Path parameters: `workspace_id` (UUID). No request body.

### Backend behavior

- Owner-only. Admins and below receive 403.
- Idempotent — a workspace with no override returns `200` with `ca_bundle_fingerprint: null` and no audit line.
- NOT gated by `require_ca_bundle_pinned`. The pinning policy asks "every verify-full connection has SOME pinned CA" — a per-connection bundle satisfies that on its own. Removing the workspace layer only widens the operator's task; enforcing here would require a live scan of every connection's bundle.

### Response

Status: `200`

```json
{
  "workspace_id": "9b2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
  "ca_bundle_fingerprint": null
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Bundle removed (or already absent). |
| `403` | Not owner, or share-link guest. |
| `404` | Workspace not found or inactive. |

---

## DELETE /workspaces/{workspace_id}

Soft-delete an active workspace. This is an owner-only workspace lifecycle mutation; authorization is based on the caller's current workspace role, not the historical `created_by` value.

### Backend behavior

- Requires a valid bearer credential scoped to the same `workspace_id`.
- Allows interactive workspace-scoped access tokens and workspace-scoped API keys when the authenticated principal is the current workspace owner. This keeps the API usable as the CLI foundation while still requiring explicit owner-level authority for the destructive action.
- Rejects account-scoped tokens, credentials scoped to another workspace, share-link guests, non-members, and members below `owner`.
- Does not accept a request body or query parameters.
- Soft-deletes the workspace by setting `is_active` to `false` and `deleted_at` to the current UTC timestamp; it does not physically remove the workspace row.
- Rewrites `slug` to a `deleted-<workspace_id>` placeholder and clears `subdomain` to `null` in the same transaction, freeing both unique fields for reuse by a future workspace (mirroring how `DELETE /users/me` frees the deleted account's email).
- Bumps the workspace auth version in the same transaction so existing workspace-scoped credentials are invalidated after deletion.
- Publishes a `workspace_deleted` security signal after the delete transaction commits.
- Returns `204 No Content` and no response body when the delete succeeds.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Workspace to soft-delete. Must match the credential's workspace scope. |

### Request

No request body.

### Response

Status: `204`

```txt
(empty body)
```

No response body.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Credential is scoped to this workspace, caller is the current owner, workspace is active, and the soft-delete commits. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive, or otherwise fails shared auth. |
| `403` | Credential is not scoped to this workspace, caller is a share-link guest, caller is not an active member, or caller is not the current owner. |
| `404` | Workspace does not exist or is already inactive after owner validation succeeds. |
| `422` | `workspace_id` is not a valid UUID. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped token or credential scoped to another workspace. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts this owner-only mutation. |
| `403` | `"Not a member of this active workspace."` | User is not an active member of this workspace. |
| `403` | `"Requires owner role."` | User is a member but not the current owner. |
| `403` | `"Only the current workspace owner can delete this workspace."` | Service-layer owner invariant rejects a caller that is not the current owner. |
| `404` | `"Workspace not found."` | Workspace is missing or inactive after access validation. |
| `422` | FastAPI validation error array | Path validation fails. |

### Frontend intent

- Show this action only to the current workspace owner.
- Send no request body.
- Treat `204` as final success and immediately remove the workspace from local workspace lists/navigation state.
- Do not expect JSON on success.
- On `403`, refresh workspace membership/role state before showing retry actions.
- CLI clients may call this route with a workspace-scoped API key only when the API key owner is still the current workspace owner for that same workspace.

---

## GET /workspaces/{workspace_id}/members

List active membership rows for an active workspace. This is a workspace-scoped read route for team roster UI and CLI inspection.

### Backend behavior

- Requires viewer access to the requested workspace.
- Accepts interactive workspace-scoped access tokens, workspace-scoped API keys, and share-link guest sessions only when the credential is scoped to `workspace_id`.
- Rejects account-scoped tokens and credentials scoped to another workspace.
- Verifies the workspace is still active before returning members, including for share-link guest sessions.
- Returns membership rows for the active workspace only, and only for members whose account is still active — a member who has soft-deleted their own account (`DELETE /users/me`) no longer appears in this list even though their membership row still exists.
- Exposes each member's current display name (`name`, resolved from `User.full_name`), role, avatar and, for owners and admins only, email. Members are referenced by name in the workspace.
- `email` is `null` unless the caller's workspace role is owner or admin. Editors, viewers and share-link guests always get `null`. `null` means "not visible to you", not "the member has no email".
- `avatar_url` is resolved like `/users/me`: the member's active custom upload if there is one, otherwise their platform avatar. `null` only when no avatar can be resolved.
- Does not expose profile fields beyond these, invite state, or API-key state.
- Does not mutate workspace state, membership state, auth versions, share links, API keys, or notification state.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Workspace whose active members will be listed. Must match the credential's workspace scope. |

### Request

No request body.

### Response

Status: `200`

```json
{
  "members": [
    {
      "user_id": "cdb8a289-10f2-47b2-a0f8-1194b7260a1d",
      "name": "Ada Lovelace",
      "email": "ada@example.com",
      "avatar_url": "https://cdn.example.com/avatars/ada.png",
      "role": "owner",
      "joined_at": "2026-06-01T12:00:00+00:00"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `members` | array | Membership rows for the active workspace. |
| `members[].user_id` | UUID string | Member account id (stable key). |
| `members[].name` | string | Member's current display name, resolved from `User.full_name`. Members are referenced by this name. Mutating the user's `full_name` updates this everywhere — it is never duplicated onto `workspace_members`. |
| `members[].email` | string or null | Member's account email. Present only when the caller is an owner or admin; `null` for every other caller. |
| `members[].avatar_url` | string or null | Effective avatar URL, the same value `/users/me` returns as `avatar_url`. |
| `members[].role` | string | Workspace role: `owner`, `admin`, `editor`, or `viewer`. |
| `members[].joined_at` | ISO 8601 datetime string | Time the membership row was created. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Credential has viewer access to the requested active workspace. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive, or otherwise fails shared auth. |
| `403` | Credential is valid but not scoped to this workspace, has no active membership, or lacks viewer access. |
| `404` | Workspace does not exist or is inactive after viewer validation succeeds. |
| `422` | `workspace_id` is not a valid UUID. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped token or credential scoped to another workspace. |
| `403` | `"Not a member of this active workspace."` | User is not an active member of this workspace. |
| `404` | `"Workspace not found."` | Workspace is missing or inactive after access validation. |
| `422` | FastAPI validation error array | Path validation fails. |

### Frontend intent

- Use this route to render roster/role UI for a selected active workspace.
- Treat `members` as membership metadata only; fetch profile details from user/profile routes only if the UI has an explicit need and permission.
- On `404`, remove the workspace from selected-workspace UI and stop member polling.
- Share-link guest clients must not assume a valid guest session means the workspace is still active; `404` is terminal for that selected workspace.

---

## POST /workspaces/{workspace_id}/invite

Create a 7-day workspace invitation and enqueue the invite email for delivery. This is an admin-level workspace mutation.

### Backend behavior

- Requires admin access to the requested active workspace.
- Accepts interactive workspace-scoped access tokens and workspace-scoped API keys only when the credential is scoped to `workspace_id`.
- Rejects account-scoped tokens, credentials scoped to another workspace, share-link guests, editors, viewers, and non-members.
- Enforces role hierarchy: owners may invite admins/editors/viewers; admins may invite editors/viewers; nobody may invite a role equal to or higher than their own role.
- Enforces the workspace member limit before persisting the invite. Limit failures are expected business rejections and return `403`, not `500`.
- Enforces the workspace invite rate limit before persisting the invite.
- Commits the invite before returning.
- Attempts to enqueue the invite email after the invite exists. Email enqueue failure is non-fatal after invite commit; the returned token remains valid even if email delivery is delayed or fails.
- Returns the raw invite token because the frontend/CLI may need to show or copy the direct accept link when email delivery is unavailable.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Workspace that will receive the invited member. Must match the credential's workspace scope. |

### Request

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `email` | email string | Yes | Valid email address, max 255 characters. | Invite recipient. The recipient must accept using an account with the same email. |
| `role` | string | No | One of `owner`, `admin`, `editor`, `viewer`. Defaults to `viewer`. Must be lower than the actor's current role. | Requested role for the invitee after acceptance. |

```json
{
  "email": "teammate@example.com",
  "role": "editor"
}
```

### Response

Status: `201`

```json
{
  "token": "x4LjS4uTWZ...",
  "email": "teammate@example.com",
  "expires_at": "2026-06-13T12:00:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `token` | string | Raw invite token used by `POST /invites/{token}/accept`. Valid even if invite email delivery fails after commit. |
| `email` | email string | Invite recipient. |
| `expires_at` | ISO 8601 datetime string | Invite expiration time, currently 7 days after creation. |

### Status Codes

| Code | When |
| --- | --- |
| `201` | Actor has admin-or-owner access, request body is valid, workspace is active, rate limit allows the action, member limit allows the action, and the invite is committed. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive, or otherwise fails shared auth. |
| `403` | Credential is not scoped to this workspace, caller is not an admin/owner, caller tries to invite an equal-or-higher role, or the workspace member limit blocks the invite. |
| `404` | Workspace does not exist or is inactive after admin validation succeeds. |
| `429` | Workspace invite rate limit is exceeded. |
| `422` | `workspace_id` is not a valid UUID, `email` is invalid or longer than 255 characters, or `role` is not a valid workspace role. |
| `500` | Or invite persistence fails unexpectedly. |
| `503` | JWT/share-link auth state validation or invite rate-limit enforcement cannot validate current state because required infrastructure is unavailable. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped token or credential scoped to another workspace. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts this admin-only mutation. |
| `403` | `"Not a member of this active workspace."` | User is not an active member of this workspace. |
| `403` | `"Requires admin role."` | User is below admin role. |
| `403` | `"You cannot invite someone with a role equal to or higher than yours."` | Actor attempts to invite a peer-or-higher role. |
| `403` | String starting with `"Workspace member limit reached"` | Workspace plan/member capacity blocks the invite. |
| `404` | `"Workspace not found."` | Workspace is missing or inactive after access validation. |
| `429`/`503` | `"Workspace invites are temporarily unavailable. Please try again shortly."` | Invite rate limit blocks the action or rate-limit infrastructure is unavailable. |
| `422` | FastAPI validation error array | Path/body validation fails. |

### Frontend intent

- Show invite controls only to workspace admins and owners.
- Hide or disable role choices that are equal to or higher than the actor's role.
- Treat `201` as invite creation success even if the invitee later reports no email; the returned token can be used to construct a direct accept link.
- On member-limit `403`, prompt the actor to upgrade or remove members before retrying.
- On `429`/`503`, preserve form state and let the actor retry later.

---

## GET /workspaces/{workspace_id}/invites

List invites that are neither accepted nor revoked, newest first, so an admin can see what is outstanding. Capped at 200 rows.

### Authentication

Bearer token scoped to the workspace. Minimum role: **admin**.

### Request

No request body, no query parameters.

### Backend behavior

Reads invites for this workspace that are unaccepted and unrevoked, newest first, at most 200. `status` is `expired` when `expires_at` has passed. Read-only.

### Frontend intent

Render a "Pending invites" table with Resend and Revoke actions. Offer only Resend on `expired` rows, and hide actions for roles at or above the viewer's own role, since the server refuses them.

### Response

Status: `200`

```json
{
  "invites": [
    {
      "id": "uuid",
      "email": "new.person@example.com",
      "role": "editor",
      "invited_by": "uuid",
      "status": "pending",
      "created_at": "2026-11-19T10:00:00+00:00",
      "expires_at": "2026-11-26T10:00:00+00:00"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `invites[].id` | string (UUID) | Use it for resend and revoke |
| `invites[].status` | `"pending"` or `"expired"` | `expired` invites stay in the list so they can be resent |

The invite token is never returned here. It exists only in the email and in the `POST /workspaces/{id}/invite` response.

### Status Codes

| Code | When |
| --- | --- |
| `200` | List returned (possibly empty) |
| `403` | Not scoped to this workspace, not a member, or below admin |
| `422` | Invalid workspace UUID |

---

## POST /workspaces/{workspace_id}/invites/{invite_id}/resend

Replace the invite's token, restart its 7 day window and email the new link. The previous link stops working at once.

### Authentication

Bearer token scoped to the workspace. Minimum role: **admin**, and the invite's role must be below the caller's role (an admin cannot resend an admin invite).

### Request

No request body.

| Param | Type | Notes |
| --- | --- | --- |
| `workspace_id` | path UUID | Must match the token's workspace |
| `invite_id` | path UUID | An `id` from the invite list |

### Backend behavior

1. Locks the invite row, requires it to be unaccepted and unrevoked (expired is fine).
2. Applies the same per-workspace, per-user hourly invite rate limit as `POST /workspaces/{id}/invite`, before touching the invite.
3. Rotates the token, sets `expires_at` to now plus 7 days, commits, then enqueues the email. Email failure is non-fatal, as on create.

### Response

Status: `200`

```json
{ "id": "uuid", "email": "new.person@example.com", "expires_at": "2026-11-26T10:00:00+00:00" }
```

The new token is not returned. It is only delivered by email.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Invite re-sent |
| `403` | Not an admin, or the invite's role is not below the caller's |
| `404` | Workspace inactive, or invite not found, already accepted or revoked (another workspace's invite id is indistinguishable) |
| `429` | Invite rate limit exceeded |
| `503` | Rate limiter unavailable (fails closed) |

---

## DELETE /workspaces/{workspace_id}/invites/{invite_id}

Revoke a pending invite. The row is kept with `revoked_at` set, and its token is refused on acceptance from then on.

### Authentication

Bearer token scoped to the workspace. Minimum role: **admin**, and the invite's role must be below the caller's role.

### Request

No request body.

| Param | Type | Notes |
| --- | --- | --- |
| `workspace_id` | path UUID | Must match the token's workspace |
| `invite_id` | path UUID | An `id` from the invite list |

### Backend behavior

1. Locks the invite row and requires it to be unaccepted and not already revoked.
2. Refuses with `403` when the invite's role is not below the caller's role.
3. Sets `revoked_at`; the row is kept for the record. The token is refused on acceptance from then on, exactly like an unknown token.

### Response

Status: `204` with no body.

```http
HTTP/1.1 204 No Content
```

### Status Codes

| Code | When |
| --- | --- |
| `204` | Invite revoked |
| `403` | Not an admin, or the invite's role is not below the caller's |
| `404` | Invite not found, already accepted, or already revoked (a repeat call is `404`, not `204`) |

### Frontend behavior

Remove the row on `204` and on `404`; both mean the invite is no longer pending.

---

## POST /invites/{token}/accept

Accept a workspace invitation for the authenticated account user. This is an account-level membership mutation because the invite token determines the target workspace.

### Backend behavior

- Requires an interactive account-scoped JWT access token (`workspace_id: null`) for an already email-verified account.
- Rejects workspace-scoped API keys and workspace-scoped JWTs because invite acceptance changes account membership and must not be controlled by a credential scoped to some existing workspace.
- Rejects share-link guest sessions because guests are not account users.
- Does not accept a request body.
- Requires the invite token to exist, be unaccepted, be unrevoked, be unexpired, and belong to the authenticated account email. A revoked invite or a token replaced by a resend is refused with the same `400 Invite not found or already accepted.` as an unknown token.
- Requires the invite workspace to still exist and be active before creating membership.
- Rejects users who are already active members of the invite workspace.
- Enforces the workspace member limit before creating membership.
- Serializes invite acceptance by locking the invite/workspace rows and relies on a database uniqueness invariant so one account can have at most one membership row per workspace.
- Creates the membership, marks the invite accepted, bumps the workspace auth version, and commits in the invite-acceptance service flow.
- Returns the accepted workspace id and assigned role. It does not mint fresh tokens; clients should refresh tokens for the accepted workspace after success.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `token` | string | Yes | Raw invite token returned by `POST /workspaces/{workspace_id}/invite` or delivered by invite email. |

### Request

No request body.

### Response

Status: `200`

```json
{
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "role": "editor"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Workspace the user joined. |
| `role` | string | Role assigned from the invite: `owner`, `admin`, `editor`, or `viewer`. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Account-scoped interactive token is valid, invite is valid, workspace is active, member limit allows acceptance, membership is committed. |
| `400` | Invite is missing, already accepted, expired, belongs to a different email, user is already a member, or workspace member limit blocks acceptance. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive, or otherwise fails shared auth. |
| `403` | Credential is a share-link guest, API key, or workspace-scoped JWT instead of an interactive account-scoped access token. |
| `404` | Invite workspace does not exist or is inactive. |
| `500` | Or invite acceptance persistence fails unexpectedly. |
| `503` | JWT/share-link auth state validation cannot validate current state because required infrastructure is unavailable. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `400` | `"Invite not found or already accepted."` | Token does not identify an open invite. |
| `400` | `"Invite has expired."` | Invite expiry has passed. |
| `400` | `"This invite was sent to a different email address."` | Authenticated account email does not match invite email. |
| `400` | `"You are already a member of this workspace."` | Account is already an active member, including duplicate concurrent acceptance attempts collapsed by the membership uniqueness invariant. |
| `400` | String starting with `"Workspace member limit reached"` | Workspace plan/member capacity blocks acceptance. |
| `403` | `"Interactive account access token required for invite acceptance."` | API key or workspace-scoped JWT attempts to accept an invite. |
| `403` | `"Share-link guests cannot perform account operations."` | Share-link guest attempts invite acceptance. |
| `404` | `"Workspace not found."` | Invite workspace is missing or inactive. |
| `422` | FastAPI validation error array | Path validation fails. |

### Frontend intent

- Call this route only after email verification with an account-scoped interactive access token.
- Do not call this route with API keys, selected-workspace tokens, or share-link guest sessions.
- On `200`, request/refresh a workspace-scoped token for the returned `workspace_id` before navigating into workspace-scoped routes.
- On `400`, show an invite-specific failure message and let the user request a new invite.
- On `404`, treat the invite target workspace as unavailable and do not retry automatically.

---

## PATCH /workspaces/{workspace_id}/members/{target_user_id}

Change an active workspace member's role. This is a privileged membership mutation and is safe against stale role checks: the service re-locks the actor and target membership rows before applying the change.

### Backend behavior

- Requires a workspace-scoped credential for `workspace_id`; account-scoped tokens and credentials scoped to another workspace are rejected.
- Rejects share-link guest sessions because share links are viewer-only.
- Requires the current actor role to be at least `admin` at request time and again at mutation time.
- Locks the actor and target membership rows in the active workspace before mutating so concurrent role changes cannot use stale authorization decisions.
- Requires the target member to still exist in the active workspace at mutation time.
- Allows an actor to manage only members with a strictly lower role.
- Allows assigning only roles strictly lower than the actor's current role.
- Does not transfer ownership; owner assignment remains blocked here because an owner cannot assign an equal `owner` role through this route.
- Bumps the workspace auth version and commits when the role changes. Every workspace-scoped access token issued before the change, for every member, then fails with `401` `"Workspace token has been revoked."`; call `POST /refresh` with the `workspace_id` to get a new one. Roles are never carried in the token: each request reads the current role, so the new role applies to the next request.
- After the commit, broadcasts `member_role_changed` with `entity_id` set to `target_user_id` and `role` set to the new role. Open sockets stay connected, so this is how other tabs and the affected member learn about the change.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Workspace containing the actor and target member. Must match the credential workspace scope. |
| `target_user_id` | UUID string | Yes | Account user whose workspace role should change. |

### Request

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `role` | string | Yes | One of `owner`, `admin`, `editor`, `viewer`. The actor must currently have a strictly higher role than this value. | New role to assign. |

```json
{
  "role": "editor"
}
```

### Response

Status: `200`

```json
{
  "updated": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `updated` | boolean | Always `true` after the role update commits. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Actor and target are active workspace members, actor can manage target/current requested role, and update commits. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive/unverified, or otherwise fails shared auth. |
| `403` | Credential is not scoped to this workspace, actor is not an active member, actor is below admin, actor cannot manage target's current role, actor cannot assign requested role, or share-link guest attempts mutation. |
| `404` | Target member is absent by mutation time. |
| `422` | Path UUID validation fails or `role` is not one of the allowed `WorkspaceRole` values. |
| `500` | Persistence fails unexpectedly. |
| `503` | JWT/share-link auth state validation cannot validate current state because required infrastructure is unavailable. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped token or credential scoped to another workspace. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts mutation. |
| `403` | `"Not a member of this active workspace."` | Actor is no longer an active member when checked. |
| `403` | `"Requires admin role."` | Actor is below admin when checked. |
| `403` | `"Cannot manage a member with equal or higher role."` | Target's current locked role is equal to or higher than actor's current locked role. |
| `403` | `"Cannot assign a role equal to or higher than your own."` | Requested role is equal to or higher than actor's current locked role. |
| `404` | `"Member not found."` | Target member does not exist or disappears before mutation. |
| `422` | FastAPI validation error array | Path UUID validation fails or role enum validation fails. |

### Frontend intent

- Send only `role`; do not send target email, actor role, or workspace state. The backend re-derives authority from current persisted membership.
- Treat `403` as a stale-permissions signal and refresh the member list/current session before offering another role mutation.
- Treat `404` as target membership drift; remove the member row from UI and do not retry automatically.
- Use the ownership-transfer route, not this route, for owner handoff.

---

## DELETE /workspaces/{workspace_id}/members/{target_user_id}

Remove an active workspace member from the workspace. This is a privileged membership mutation; the service locks current actor and target membership rows before deleting so stale route-level role reads cannot remove a member that became unmanageable concurrently.

### Backend behavior

- Requires a workspace-scoped credential for `workspace_id`; account-scoped tokens and credentials scoped to another workspace are rejected.
- Rejects share-link guest sessions because share links are viewer-only.
- Requires the current actor role to be at least `admin` at request time and again at deletion time.
- Locks the actor and target membership rows in the active workspace before deleting.
- Requires the target member to still exist in the active workspace at deletion time.
- Allows an actor to remove only members with a strictly lower role.
- Does not remove owners by admins or peers; use ownership transfer/delete-workspace flows for owner lifecycle changes.
- Does not serve as a self-leave route; clients should use `DELETE /workspaces/{workspace_id}/leave` for voluntary leave.
- Bumps the workspace auth version and commits when a row is deleted, then broadcasts `member_left` after the commit succeeds.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Workspace containing the actor and target member. Must match the credential workspace scope. |
| `target_user_id` | UUID string | Yes | Account user whose workspace membership should be removed. |

### Response

Status: `204`

```txt
(empty body)
```

No response body.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Actor and target are active workspace members, actor can remove target's current locked role, deletion commits, and security broadcast is sent. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive/unverified, or otherwise fails shared auth. |
| `403` | Credential is not scoped to this workspace, actor is not an active member, actor is below admin, actor cannot remove target's current role, or share-link guest attempts mutation. |
| `404` | Target member is absent by deletion time. |
| `422` | Path UUID validation fails. |
| `500` | Persistence or post-commit security broadcast fails unexpectedly. |
| `503` | JWT/share-link auth state validation cannot validate current state because required infrastructure is unavailable. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped token or credential scoped to another workspace. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts mutation. |
| `403` | `"Not a member of this active workspace."` | Actor is no longer an active member when checked. |
| `403` | `"Requires admin role."` | Actor is below admin when checked. |
| `403` | `"Cannot remove a member with equal or higher role."` | Target's current locked role is equal to or higher than actor's current locked role. |
| `404` | `"Member not found."` | Target member does not exist or disappears before deletion. |
| `422` | FastAPI validation error array | Path UUID validation fails. |

### Frontend intent

- Do not send a request body.
- Treat `204` as final removal and immediately remove the member row from UI.
- Treat `403` as stale-permissions/member-list state; refresh current membership and roles before offering another removal.
- Treat `404` as target membership drift; remove the member row from UI and do not retry automatically.
- Use the leave route for self-removal and ownership-transfer/delete-workspace routes for owner lifecycle actions.

---

## POST /workspaces/{workspace_id}/transfer-ownership

Transfers workspace ownership from the current owner to another existing member of an active workspace.

### Request

Path parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Must match the workspace scope on the caller's token or API key. |

### Authentication

- Requires a workspace-scoped access token or API key for the same `workspace_id`.
- Requires the caller to still be the current `owner` at transfer time.
- Share-link guests are rejected.
- Account-scoped or cross-workspace credentials are rejected before service execution.
- The service locks/revalidates the active workspace and both membership rows before changing roles.

### Request

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `target_user_id` | UUID string | Yes | Must identify an existing member of this active workspace. | The target becomes `owner`; the current owner becomes `admin`. |

```json
{
  "target_user_id": "70e7c5e2-b883-4626-b85b-a9f67f7c3be9"
}
```

### Response

```json
{
  "transferred": true,
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "new_owner": "70e7c5e2-b883-4626-b85b-a9f67f7c3be9"
}
```

### Frontend behavior

- Demotes the current owner membership row to `admin`.
- Promotes `target_user_id` membership row to `owner`.
- Bumps workspace auth version so stale workspace-scoped credentials are invalidated.
- Self-transfer (target is already the owner) succeeds with no net role change but still bumps the auth version.
- After the commit, broadcasts `member_role_changed` for the new owner (`role: "owner"`) and for the previous owner (`role: "admin"`). A self-transfer sends only the first.
- Does not activate inactive workspaces. If the workspace is inactive, activate/restore it first, then retry the ownership transfer.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Ownership was transferred. |
| `400` | Target user is not an existing member, or the workspace is inactive and must be activated first. |
| `403` | Credential is not scoped to this workspace, caller is not the current owner, or caller is a share-link guest. |
| `404` | Workspace does not exist. |
| `422` | FastAPI/Pydantic validation failed for `workspace_id` or `target_user_id`. |

### Error Codes

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `400` | `"Workspace must be active before ownership can be transferred."` | Workspace exists but is inactive/deleted. |
| `400` | `"Target user must already be a workspace member."` | Target is not a member of the active workspace at locked transfer time. |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped or cross-workspace credential. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts ownership transfer. |
| `403` | `"Only a current workspace owner can transfer ownership."` | Caller is not the current owner by locked transfer time. |
| `404` | `"Workspace not found."` | Workspace does not exist. |
| `422` | FastAPI validation error array | Invalid path/body shape. |

### Frontend intent

- Only show this action to the current owner in active workspace settings.
- Require explicit confirmation because the caller is demoted to `admin`.
- On success, refresh workspace membership/session state because workspace auth version changes.
- On inactive-workspace `400`, present restore/activate workspace as the prerequisite action instead of retrying transfer.

---

## DELETE /workspaces/{workspace_id}/leave

Leave an active workspace as the authenticated member. This is a self-removal route; privileged removal of another user uses `DELETE /workspaces/{workspace_id}/members/{target_user_id}`.

### Backend behavior

- Requires a workspace-scoped credential for `workspace_id`; account-scoped tokens and credentials scoped to another workspace are rejected before service execution.
- Rejects share-link guest sessions because share links are not workspace memberships.
- Requires the authenticated user to be an active member of the workspace.
- Does not accept a request body.
- Locks the current member row and all owner rows before deciding whether an owner may leave.
- Allows non-owner members to leave.
- Allows an owner to leave only when another owner still exists under the locked owner-row view.
- Refuses to leave the workspace ownerless; the sole owner must transfer ownership or delete the workspace instead.
- Bumps the workspace auth version and commits when the membership row is deleted, then broadcasts `member_left` after commit succeeds.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Workspace the authenticated member wants to leave. Must match the credential workspace scope. |

### Response

Status: `204`

```txt
(empty body)
```

No response body.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Credential is scoped to the workspace, user is an active member, owner-safety rules pass, deletion commits, and security broadcast is sent. |
| `400` | The authenticated user is the only owner and cannot leave without transferring ownership or deleting the workspace. |
| `401` | Authorization header is missing, expired, invalid, revoked, inactive/unverified, or otherwise fails shared auth. |
| `403` | Credential is not scoped to this workspace or is a share-link guest session. |
| `404` | Authenticated user is not an active member by deletion time. |
| `422` | `workspace_id` path parameter fails UUID validation. |
| `500` | Persistence or post-commit security broadcast fails unexpectedly. |
| `503` | JWT/share-link auth state validation cannot validate current state because required infrastructure is unavailable. |

**Error Response Shapes**

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `400` | `"You are the only owner of this workspace and cannot leave. Transfer ownership to another member first, or delete the workspace."` | Sole owner attempts to leave. |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped token or credential scoped to another workspace. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts self-leave. |
| `404` | `"You are not a member of this workspace."` | Authenticated user is not an active member by deletion time. |
| `422` | FastAPI validation error array | `workspace_id` is not a UUID. |

### Frontend intent

- Call this route only with a credential scoped to the workspace being left.
- Do not call this route for share-link guests; they should close the guest session instead.
- On `204`, clear the selected workspace locally and navigate to account workspace selection.
- On sole-owner `400`, present ownership transfer or workspace deletion as the next explicit action.
- On `403` or `404`, refresh the user's workspace list/session state before retrying.

---

## POST /workspaces/{workspace_id}/share-links

Creates a read-only guest share link for an active workspace. This is a privileged workspace mutation, not a viewer/share-link action.

### Request

Path parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Must match the workspace scope on the caller's token or API key. |

### Authentication

- Requires a workspace-scoped access token or API key for the same `workspace_id`.
- Requires the caller to be a current `admin` or `owner` member at mutation time.
- Share-link guests are rejected.
- Account-scoped or cross-workspace credentials are rejected before service execution.
- The service locks the active workspace/member authorization row before inserting the share link. A stale route-level role check is not trusted for creation.

### Request

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `label` | string | No | Max 120 characters. Defaults to `Share link`. | Human-facing label for the creator/admin list. |
| `expires_in_days` | integer or null | No | `1–365` when provided. | Sets both link expiry and guest-session expiry. `null` means no expiry. |
| `max_uses` | integer or null | No | `1–100000` when provided. | Maximum successful redemptions. `null` means unlimited while active/unexpired. |

```json
{
  "label": "Readonly onboarding link",
  "expires_in_days": 7,
  "max_uses": 25
}
```

### Response

`201 Created` returns the raw token exactly once in the response so the frontend can show/copy the share URL.

```json
{
  "id": "2f616d22-3e91-49a7-9865-f7719235ec61",
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "token": "raw-share-token",
  "share_url": "https://app.example.com/share/raw-share-token",
  "label": "Readonly onboarding link",
  "role": "viewer",
  "expires_at": "2026-06-14T12:00:00+00:00",
  "max_uses": 25,
  "use_count": 0,
  "created_at": "2026-06-07T12:00:00+00:00"
}
```

**State Changes / Invariants**

- Inserts one active `WorkspaceShareLink` with viewer-only role.
- Creation is serialized against workspace deletion by locking/revalidating the active workspace before insert.
- Creation is serialized against role changes by locking/revalidating the actor membership before insert.
- Share-link redemption and guest-session validation also require the linked workspace to remain active; a link for a deleted workspace cannot be redeemed or resumed.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Share link was created. |
| `403` | Credential is not scoped to this workspace, caller is below admin, or caller is a share-link guest. |
| `404` | Workspace is missing or inactive by locked creation time. |
| `422` | FastAPI/Pydantic validation failed for `workspace_id`, `label`, `expires_in_days`, or `max_uses`. |
| `400` | `TEAM_REQUEST_INVALID`: The request failed validation; the reason is in `message`. |

### Error Codes

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped or cross-workspace credential. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts to create another share link. |
| `403` | `"Requires admin role."` | Caller is not a current admin/owner by locked mutation time. |
| `404` | `"Workspace not found."` | Workspace is missing or inactive by locked mutation time. |
| `422` | FastAPI validation error array | Invalid path or body shape. |

### Frontend intent

- Use this route only from admin/owner workspace settings.
- Treat the returned `token`/`share_url` as sensitive copyable material.
- If a `403` or `404` happens after the UI already believed the user was admin, refresh workspace membership/workspace state because the backend revalidates under lock and may be seeing a newer state.

---

## GET /workspaces/{workspace_id}/share-links

Lists active share links for an active workspace so admins can inspect, copy, or revoke existing guest access links.

### Request

Path parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Must match the workspace scope on the caller's token or API key. |

### Authentication

- Requires a workspace-scoped access token or API key for the same `workspace_id`.
- Requires the caller to be a current `admin` or `owner` member at list time.
- Share-link guests are rejected.
- Account-scoped or cross-workspace credentials are rejected before service execution.
- The service locks/revalidates the active workspace/member authorization row before returning raw share-link tokens. A stale route-level admin check is not trusted for sensitive token listing.

### Request

No body and no query parameters.

### Response

`200 OK` returns active share links ordered newest first. The response intentionally includes raw `token` and `share_url` values because this admin surface is used to copy/re-share links. Treat these values as bearer secrets.

```json
{
  "share_links": [
    {
      "id": "2f616d22-3e91-49a7-9865-f7719235ec61",
      "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
      "token": "raw-share-token",
      "share_url": "https://app.example.com/share/raw-share-token",
      "label": "Readonly onboarding link",
      "role": "viewer",
      "expires_at": "2026-06-14T12:00:00+00:00",
      "max_uses": 25,
      "use_count": 3,
      "created_at": "2026-06-07T12:00:00+00:00"
    }
  ]
}
```

**State / Visibility Rules**

- Only active `WorkspaceShareLink` rows are returned.
- The linked workspace must still be active when the list query runs.
- If the workspace is deleted/inactivated between route entry and listing, the route returns `404` instead of exposing share-link tokens.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Active share-link list returned. May be empty. |
| `403` | Credential is not scoped to this workspace, caller is below admin, or caller is a share-link guest. |
| `404` | Workspace is missing or inactive by locked list time. |
| `422` | `workspace_id` is not a UUID. |
| `400` | `TEAM_REQUEST_INVALID`: The request failed validation; the reason is in `message`. |

### Error Codes

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped or cross-workspace credential. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts to list links. |
| `403` | `"Requires admin role."` | Caller is not a current admin/owner by locked list time. |
| `404` | `"Workspace not found."` | Workspace is missing or inactive by locked list time. |
| `422` | FastAPI validation error array | Invalid path shape. |

### Frontend intent

- Use this route only in admin/owner workspace settings.
- Do not render this route for share-link guests or members below admin.
- Treat every returned `token`/`share_url` as sensitive bearer material.
- On `403` or `404`, refresh workspace membership/workspace state before retrying because the backend revalidates under lock and may be seeing a newer state than the UI.

---

## DELETE /workspaces/{workspace_id}/share-links/{token}

Revokes a workspace share link and invalidates existing guest sessions created from that link.

### Request

Path parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Must match the workspace scope on the caller's token or API key. |
| `token` | string | Raw share-link token to revoke. |

### Authentication

- Requires a workspace-scoped access token or API key for the same `workspace_id`.
- Requires the caller to be a current `admin` or `owner` member at revocation time.
- Share-link guests are rejected.
- Account-scoped or cross-workspace credentials are rejected before service execution.
- The service locks/revalidates the active workspace/member authorization row before revoking the link. A stale route-level admin check is not trusted for sensitive revocation.

### Request

No body and no query parameters.

### Response

`204 No Content` on success. The response body is empty.

```txt
(empty body)
```

### Frontend behavior

- Sets the matching `WorkspaceShareLink.is_active` to `false`.
- Sets `revoked_at` on unrevoked guest-session redemptions for that share link.
- Emits and awaits the `share_link_revoked` security signal after the DB commit.
- WebSocket sessions authenticated through the revoked link are closed with access-revoked semantics.
- The linked workspace must still be active when revocation runs; if the workspace was deleted/inactivated between route entry and service execution, the route returns `404` and does not revoke.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Share link exists in the active workspace and revocation completed. Already inactive links are treated as existing links and remain inactive. |
| `403` | Credential is not scoped to this workspace, caller is below admin, or caller is a share-link guest. |
| `404` | Workspace is missing/inactive, or no share link with `token` exists in this workspace. |
| `422` | `workspace_id` is not a UUID. |
| `400` | `TEAM_REQUEST_INVALID`: The request failed validation; the reason is in `message`. |

### Error Codes

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `403` | `"Token is not scoped to this workspace."` | Account-scoped or cross-workspace credential. |
| `403` | `"Share-link guests have viewer-only workspace access."` | Share-link guest attempts to revoke a link. |
| `403` | `"Requires admin role."` | Caller is not a current admin/owner by locked revocation time. |
| `404` | `"Workspace not found."` | Workspace is missing or inactive by locked revocation time. |
| `404` | `"Share link not found."` | No share link with `token` exists in this active workspace. |
| `422` | FastAPI validation error array | Invalid path shape. |

### Frontend intent

- Use this route only in admin/owner workspace settings.
- Treat `204` as final: remove the link from local state and close any UI for copied/shareable URLs.
- On `403` or `404`, refresh workspace membership/workspace state before retrying because the backend revalidates under lock and may be seeing a newer state than the UI.

---

## POST /share-links/{token}/redeem

Redeems a public workspace share link into a share-link guest session. This is the route used by anonymous/public visitors who open a copied share URL.

### Request

Path parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `token` | string | Raw share-link token from the copied share URL. Treat as opaque bearer material; do not parse or transform it on the frontend. |

### Authentication

- No `Authorization` header is required or read by this route.
- The path `token` is the credential. Anyone holding a valid token can attempt redemption.
- Redemption succeeds only when the share link is active, unexpired, not exhausted for a new redemption, and its workspace is still active.
- If the linked workspace has been deleted/inactivated, redemption and guest-session resume both fail as if the link is unavailable.
- The created guest session has viewer-level workspace access only. It is not an account session and cannot perform account/workspace admin mutations.

**Headers**

| Header | Required | Constraints | Notes |
| --- | --- | --- | --- |
| `Idempotency-Key` | No | Max 160 characters. Blank/whitespace-only values are treated as omitted. | Deduplicates retry of the same redemption attempt. A successful replay returns the existing guest session and does not increment `use_count` again. |
| `Content-Type` | Only when body is sent | `application/json` | Required by clients when sending `guest_session_token`. |

### Request

Body is optional.

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `guest_session_token` | string or null | No | Max 256 characters. | Existing guest session token returned by a previous redemption. When valid for this same share link, the backend resumes the session and does not increment `use_count`. |

Fresh redemption with idempotency:

```http
POST /api/v1/teams/share-links/raw-share-token/redeem
Idempotency-Key: checkout-render-01
```

Resume an existing guest session:

```json
{
  "guest_session_token": "share_session_existing_guest_token"
}
```

### Response

`200 OK` returns the share-link metadata plus a bearer guest-session token. Treat both `token` and `guest_session_token` as sensitive bearer material.

```json
{
  "id": "2f616d22-3e91-49a7-9865-f7719235ec61",
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "token": "raw-share-token",
  "share_url": "https://app.example.com/share/raw-share-token",
  "label": "Readonly onboarding link",
  "role": "viewer",
  "expires_at": "2026-06-14T12:00:00+00:00",
  "max_uses": 25,
  "use_count": 4,
  "created_at": "2026-06-07T12:00:00+00:00",
  "guest_session_token": "share_session_guest_bearer_token",
  "token_type": "bearer",
  "redemption": {
    "id": "14c751e2-0d3c-4d9d-9302-9555408995f5",
    "idempotency_key": "checkout-render-01",
    "redeemed_at": "2026-06-07T12:01:00+00:00",
    "expires_at": "2026-06-14T12:00:00+00:00",
    "idempotent_replay": false,
    "resumed_session": false
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Share-link ID. |
| `workspace_id` | UUID string | Workspace this guest session can view. |
| `token` | string | Raw public share-link token. Sensitive. |
| `share_url` | string | Absolute share URL built from the app base URL and token. |
| `label` | string | Human-facing label set by the admin/owner who created the link. |
| `role` | string | Always `viewer` for current share links. |
| `expires_at` | ISO datetime or null | Link/session expiry. `null` means no configured expiry. |
| `max_uses` | integer or null | Maximum successful fresh redemptions. `null` means unlimited while active/unexpired. |
| `use_count` | integer | Current successful fresh redemption count after this request. Idempotent replays/session resumes do not increment it. |
| `created_at` | ISO datetime | Share-link creation timestamp. |
| `guest_session_token` | string | Bearer token the frontend stores for share-link guest API calls. Sensitive. |
| `token_type` | string | Always `bearer`. |
| `redemption.id` | UUID string | Redemption/session record ID. |
| `redemption.idempotency_key` | string or null | Normalized idempotency key attached to this redemption, if any. |
| `redemption.redeemed_at` | ISO datetime | Time this guest session was originally created. |
| `redemption.expires_at` | ISO datetime or null | Guest-session expiry; matches the share-link expiry. |
| `redemption.idempotent_replay` | boolean | `true` when the response replays an existing redemption instead of creating a new one. |
| `redemption.resumed_session` | boolean | `true` when `guest_session_token` resumed an existing guest session. |

**State Changes / Invariants**

- A fresh redemption atomically increments `WorkspaceShareLink.use_count` only if the link is active, unexpired, not exhausted, and its workspace is active.
- A fresh redemption creates one `WorkspaceShareLinkRedemption` and returns the raw guest-session bearer token once in the response.
- Guest session token storage is protected server-side; the response exposes the raw token because the frontend must present it on later share-link guest requests.
- Idempotent replay returns the existing redemption for the same active link/workspace/current redemption and does not increment `use_count`.
- Guest-session resume returns the existing redemption for the same active link/workspace/current redemption and does not increment `use_count`.
- An invalid or expired `guest_session_token` is not accepted as a resume. If the share link is still redeemable, the backend may create a fresh redemption; if the link is unavailable or exhausted, it returns `404`.
- Existing idempotent replays and guest-session resumes may still succeed after `max_uses` has been reached, because they do not create a new redemption or consume another use. They still require the link, redemption, and workspace to be current.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Fresh redemption, idempotent replay, or guest-session resume succeeded. |
| `404` | Token is unknown, link is inactive/revoked, link is expired, workspace is inactive/deleted, fresh redemption is exhausted, or replay/resume is no longer current. |
| `422` | Header/body validation failed, including `Idempotency-Key` over 160 characters or `guest_session_token` over 256 characters. |

### Error Codes

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `404` | `"Share link not found or exhausted."` | The token cannot produce a current fresh redemption, idempotent replay, or session resume. |
| `422` | FastAPI validation error array | Invalid header/body shape. |

### Frontend intent

- Use this route from the public share page before calling share-link guest APIs.
- Do not send account access tokens or API keys; they are not needed and are not part of this route's contract.
- Store `guest_session_token` as sensitive bearer material and use it only for share-link guest flows.
- Send an `Idempotency-Key` when retrying a redemption after network uncertainty so refresh/retry does not consume another use.
- Send `guest_session_token` when reopening the same public share session; a successful resume returns `resumed_session: true`.
- Treat `404` as terminal for the current public link state. The UI should show an expired, revoked, exhausted, or unavailable-link state rather than retrying indefinitely.

---

## POST /workspaces/{workspace_id}/share-links/{token}/redeem

Redeems a share link through a workspace-qualified compatibility path. Use this route only when the caller already has the expected workspace context and wants the backend to reject tokens that do not belong to that workspace.

### Request

Path parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Workspace the share link is expected to belong to. The backend rejects redemption if the token belongs to a different workspace. |
| `token` | string | Raw share-link token. Treat as opaque bearer material; do not parse or transform it on the frontend. |

### Authentication

- No `Authorization` header is required or read by this route.
- The path `token` is the share-link credential, and `workspace_id` is a workspace guard.
- Redemption succeeds only when the share link belongs to `workspace_id`, is active, unexpired, not exhausted for a new redemption, and its workspace is still active.
- If the token belongs to another workspace, the backend returns the same unavailable-link response as an unknown/exhausted token.
- The created guest session has viewer-level workspace access only. It is not an account session and cannot perform account/workspace admin mutations.

**Headers**

| Header | Required | Constraints | Notes |
| --- | --- | --- | --- |
| `Idempotency-Key` | No | Max 160 characters. Blank/whitespace-only values are treated as omitted. | Deduplicates retry of the same redemption attempt for this share link and workspace. A successful replay returns the existing guest session and does not increment `use_count` again. |

### Request

No request body and no query parameters.

This route intentionally does not accept `guest_session_token`. Use `POST /share-links/{token}/redeem` when the frontend needs to resume an existing public share-link guest session.

Fresh workspace-qualified redemption with idempotency:

```http
POST /api/v1/teams/workspaces/47cc8f3c-0224-49f6-b352-4ef25fef1671/share-links/raw-share-token/redeem
Idempotency-Key: checkout-render-01
```

### Response

`200 OK` returns the same response shape as `POST /share-links/{token}/redeem`: share-link metadata plus a bearer guest-session token. Treat both `token` and `guest_session_token` as sensitive bearer material.

```json
{
  "id": "2f616d22-3e91-49a7-9865-f7719235ec61",
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "token": "raw-share-token",
  "share_url": "https://app.example.com/share/raw-share-token",
  "label": "Readonly onboarding link",
  "role": "viewer",
  "expires_at": "2026-06-14T12:00:00+00:00",
  "max_uses": 25,
  "use_count": 4,
  "created_at": "2026-06-07T12:00:00+00:00",
  "guest_session_token": "share_session_guest_bearer_token",
  "token_type": "bearer",
  "redemption": {
    "id": "14c751e2-0d3c-4d9d-9302-9555408995f5",
    "idempotency_key": "checkout-render-01",
    "redeemed_at": "2026-06-07T12:01:00+00:00",
    "expires_at": "2026-06-14T12:00:00+00:00",
    "idempotent_replay": false,
    "resumed_session": false
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Share-link ID. |
| `workspace_id` | UUID string | Workspace this guest session can view. Always matches the path `workspace_id` on success. |
| `token` | string | Raw share-link token. Sensitive. |
| `share_url` | string | Absolute share URL built from the app base URL and token. |
| `label` | string | Human-facing label set by the admin/owner who created the link. |
| `role` | string | Always `viewer` for current share links. |
| `expires_at` | ISO datetime or null | Link/session expiry. `null` means no configured expiry. |
| `max_uses` | integer or null | Maximum successful fresh redemptions. `null` means unlimited while active/unexpired. |
| `use_count` | integer | Current successful fresh redemption count after this request. Idempotent replays do not increment it. |
| `created_at` | ISO datetime | Share-link creation timestamp. |
| `guest_session_token` | string | Bearer token the frontend stores for share-link guest API calls. Sensitive. |
| `token_type` | string | Always `bearer`. |
| `redemption.id` | UUID string | Redemption/session record ID. |
| `redemption.idempotency_key` | string or null | Normalized idempotency key attached to this redemption, if any. |
| `redemption.redeemed_at` | ISO datetime | Time this guest session was originally created. |
| `redemption.expires_at` | ISO datetime or null | Guest-session expiry; matches the share-link expiry. |
| `redemption.idempotent_replay` | boolean | `true` when the response replays an existing redemption instead of creating a new one. |
| `redemption.resumed_session` | boolean | Always `false` for this route because it does not accept `guest_session_token`. |

**State Changes / Invariants**

- A fresh redemption atomically increments `WorkspaceShareLink.use_count` only if the token belongs to `workspace_id`, the link is active, the link is unexpired, the link is not exhausted, and the linked workspace is active.
- A fresh redemption creates one `WorkspaceShareLinkRedemption` and returns the raw guest-session bearer token once in the response.
- Idempotent replay returns the existing redemption for the same active link/workspace/current redemption and does not increment `use_count`.
- This route cannot resume by guest-session token. Reopening an existing public guest session must use `POST /share-links/{token}/redeem` with `guest_session_token` in the body.
- Existing idempotent replays may still succeed after `max_uses` has been reached, because they do not create a new redemption or consume another use. They still require the link, redemption, and workspace to be current.
- A token for another workspace is indistinguishable from an unavailable token at this boundary and returns `404`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Fresh redemption or idempotent replay succeeded for this workspace. |
| `404` | Token is unknown, token belongs to another workspace, link is inactive/revoked, link is expired, workspace is inactive/deleted, fresh redemption is exhausted, or replay is no longer current. |
| `422` | `workspace_id` is not a UUID or `Idempotency-Key` is over 160 characters. |

### Error Codes

Teams routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `404` | `"Share link not found or exhausted."` | The token cannot produce a current fresh redemption or idempotent replay for the path workspace. |
| `422` | FastAPI validation error array | Invalid path/header shape. |

### Frontend intent

- Prefer `POST /share-links/{token}/redeem` for normal public share pages.
- Use this workspace-qualified route only when the UI already knows the expected `workspace_id` and wants a backend guard that the token belongs to that workspace.
- Do not send account access tokens or API keys; they are not needed and are not part of this route's contract.
- Do not send a JSON body. This route is header-only apart from path parameters; a body sent anyway is silently ignored (still `200`), not rejected.
- Send an `Idempotency-Key` when retrying a redemption after network uncertainty so refresh/retry does not consume another use.
- Treat `404` as terminal for this workspace-qualified attempt. If the UI might have the wrong workspace context, retry through the public route only after the user explicitly reopens the public share URL.

---

#### WebSocket /workspaces/{workspace_id}/ws

Streams real-time workspace signals to an authenticated workspace user or redeemed share-link guest. The connection is read-mostly from the client perspective: clients may send ping frames, but domain changes arrive as server-sent JSON messages.

### Request

Path parameters:

| Parameter | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Workspace event stream to join. The query token must be scoped to this exact workspace. |

### Request

Query parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `token` | string | Yes | Workspace-scoped JWT access token or redeemed share-link guest session token. This is sensitive bearer material. |

Example:

```text
wss://api.example.com/api/v1/teams/workspaces/47cc8f3c-0224-49f6-b352-4ef25fef1671/ws?token=<workspace-or-share-session-token>
```

### Authentication

- Does not use the `Authorization` header. The WebSocket token is passed as the `token` query parameter.
- Accepts workspace-scoped JWT access tokens whose embedded `workspace_id` exactly matches the path `workspace_id`.
- Rejects account-scoped JWT access tokens and JWTs scoped to another workspace.
- JWT connections require the user, workspace, membership, user auth version, and workspace auth version to still be current.
- Accepts redeemed share-link guest session tokens only when the redemption belongs to the path workspace, is unrevoked/unexpired, the share link is active/unexpired, and the linked workspace is active.
- Does not accept API keys for WebSocket authentication.

**Connection Lifecycle**

| Step | Backend behavior | Frontend expectation |
| --- | --- | --- |
| Missing `token` | Closes with code `4001`. | Treat as unauthenticated configuration/client error. Do not retry without a token. |
| Invalid/stale/wrong-workspace token | Closes with code `4003`. | Treat as access revoked or invalid. Refresh auth/share session before reconnecting. |
| Valid token | Accepts the socket and subscribes this backend worker to workspace events if this is the first local connection for the workspace. | Start listening for JSON messages. |
| Client disconnect | Removes the socket from the local connection set and unsubscribes this worker when no local connections remain. | No response body; reconnect only if the UI still needs the stream. |

**Client Messages**

The client may send text JSON messages.

| Message | Backend behavior |
| --- | --- |
| `{ "type": "ping" }` | Responds with `{ "type": "pong" }`. |
| Invalid JSON | Ignored. |
| Any other JSON object | Ignored by this route. Domain mutations must use HTTP routes. |

**Server Messages**

Idle connections receive a server ping after roughly 30 seconds without inbound client text:

```json
{ "type": "ping" }
```

Workspace events are the typed `WorkspaceEvent` models published in `openapi.json` (see [sse-pubsub-websocket.md](./sse-pubsub-websocket.md)). For example:

```json
{
  "event": "member_left",
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "entity_id": "8f40e8cf-a45d-45ef-83ee-23bb60fe9c6f",
  "emitted_at": "2026-06-26T12:00:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `event` | string | Event name. A closed set, listed in the `WorkspaceEvent` schema. |
| `workspace_id` | UUID string | Workspace whose stream emitted the event. |
| `entity_id` | string | Identifier of the thing that changed, 1 to 64 chars. Never null. |
| `emitted_at` | datetime | When the server built the frame. |
| Event-specific fields | typed | Each event has its own fixed fields; `member_joined` and `member_role_changed` carry `role`. Unknown fields are not sent. |

**Rate Limiting / Backpressure**

- Inbound client messages are throttled in process memory before JSON parsing.
- Current throttle behavior is a burst of 50 frames, refilling at 5 frames per second per connection identity.
- If the client exceeds the policy, the server closes with code `1008` and reason `Rate limit exceeded`.
- The frontend must not reconnect immediately after `1008`; use exponential backoff starting at no less than 5 seconds.

**Server-Side Kill Switches**

Some events close affected sockets instead of only delivering a message:

| Event | Affected sockets | Close behavior |
| --- | --- | --- |
| `workspace_deleted` | All sockets for the workspace. | Closes with `4003`, reason `Workspace deleted`. |
| `member_left` | User sockets whose authenticated user ID matches `entity_id`. | Closes with `4003`, reason `Access revoked`. |
| `share_link_revoked` | Share-link guest sockets whose `share_link_id` matches `entity_id`. | Closes with `4003`, reason `Link revoked`. |

**Close Codes**

| Code | Meaning | Frontend behavior |
| --- | --- | --- |
| `4001` | Missing token. | Do not retry until a token is available. |
| `4003` | Invalid/stale token, wrong workspace, workspace deleted, membership revoked, or share link revoked. | Stop reconnect loop. If the token is stale because `user_auth_version`/`workspace_auth_version` was bumped (e.g. by a billing plan change), `POST /refresh` will also fail with `"Refresh token has been revoked."` since the refresh token carries the same stale version — send the user through full re-login rather than calling refresh. For share-link guests, re-redeem the share link. |
| `1008` | Ingress rate limit / policy violation. | Back off for at least 5 seconds before attempting reconnect. |
| `1009` | Frame larger than 64KB. | Do not retry the same payload — split it or stop sending oversized frames, then reconnect. |

### Frontend intent

- Use WebSocket only for realtime workspace refresh hints. Domain state remains authoritative through HTTP reads.
- Debounce HTTP hydration after receiving workspace events by at least 250ms to avoid request bursts.
- Treat query `token` as sensitive. Do not write WebSocket URLs containing tokens to application logs, analytics, crash reports, or browser-visible debug output.
- Use workspace-scoped JWTs for authenticated users and `guest_session_token` from share-link redemption for share-link guests.
- For share-link guest UI boundaries on table views (export `403` refusal plus blocking print UI, `Ctrl+P`/`Cmd+P`, `window.print()`, and `@media print` data rendering), see [Guest UI Restrictions](./tables.md#guest-ui-restrictions-export--print-blocking).
- Do not use API keys or account-scoped JWTs for this WebSocket route.
- On `4003`, assume the current token no longer has stream access. Do not reconnect with the same token. Do not blindly call `POST /refresh` and retry — if the close was caused by an `auth_version` bump, refresh will also fail (`"Refresh token has been revoked."`); fall back to full re-login instead.

---

### Changelog

| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-12-04 | Contract | No | The plain errors of the team routes carry a code from one closed set (`TeamErrorCode`), such as `WORKSPACE_NOT_FOUND`, `MEMBER_NOT_FOUND`, `SUBDOMAIN_RESERVED` or `INVITES_UNAVAILABLE`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Role refusals keep their own codes. |
| 2026-11-23 | Contract | No | `POST /workspaces` accepts an optional `Idempotency-Key`. A retry with the same key and name returns the original workspace instead of creating another and using a second slot; keys expire after 24 hours; a key reused with a different name returns `409` `IDEMPOTENCY_KEY_REUSED`. |
| 2026-11-22 | Contract | No | Coded `403`s extended to every domain: admin, AI, audit, extensions, monitoring, query, support, users and billing, with the typed `403` declared on every authenticated route. |
| 2026-11-25 | Contract | No | Added `ACCESS_UNVERIFIED`, `MISSING_GRANT` and `RLS_VIOLATION` to the `ForbiddenCode` enum. See [Connection access](./connections.md#capabilitiesaccess). |
| 2026-11-22 | Contract | No | Every other `403` now carries a `code` too, published as `ForbiddenErrorResponse` with the closed `ForbiddenCode` enum; see [Coded 403s](#coded-403s). Messages are unchanged. |
| 2026-11-22 | Contract | No | Role refusals carry `detail.allowed_roles`. Migration force-apply refusals moved from `409` to this `403` body. |
| 2026-11-22 | Contract | No | The role refusal body is published in `openapi.json` as `InsufficientRoleErrorResponse` on the `403` of every route that can refuse on role, in teams, connections, tables, schema, backups and migrations. Migrations refusals now carry `code` and `message` in `detail` too, and migration branch refusals carry the two roles. |
| 2026-11-22 | Contract | No | Role refusals now return `code: "INSUFFICIENT_ROLE"` with `required_role` and `current_role` in `detail` (see [Role refusals](#role-refusals)); the message is unchanged in `error`. Role changes and ownership transfers broadcast `member_role_changed`. |
| 2026-11-19 | Contract | Yes | `PATCH /workspaces/{id}/subdomain` is refused with `403 SUBDOMAIN_LOCKED` once the workspace has a subdomain. Owners can set it once; support changes it afterwards. |
| 2026-11-19 | Added | No | `GET /workspaces/by-subdomain/{label}` resolves the subdomain a browser is on to its workspace, for members only, with one `404` for every miss. Documents the wildcard DNS record the frontend host needs. |
| 2026-11-19 | Contract | No | Reserved subdomain labels (`www`, `api`, `admin`, `login`, `status`, `calyphant` and others) are refused on `PATCH .../subdomain` with `422` and skipped by auto-allocation. |
| 2026-11-19 | Added | No | `GET /workspaces/by-slug/{slug}` resolves a slug by its trailing 8 hex key only. A stale name text still resolves with `canonical: false`; a right name with a wrong key, a non-member and a malformed slug all return the same `404`. New index `ix_workspaces_slug_key`. |
| 2026-11-19 | Added | No | `PATCH /workspaces/{id}` renames a workspace (admin or owner). The slug name text follows the name; the key and the subdomain never change. Broadcasts `workspace_updated`. |
| 2026-11-19 | Fixed | No | A workspace name with no usable characters now gets the slug text `workspace` instead of a slug starting with a hyphen, and new slug keys are checked for uniqueness before use. |
| 2026-11-19 | Added | No | `GET /workspaces/{id}/members` items gain `avatar_url` and `email`. `email` is returned to owners and admins and is `null` for editors, viewers and share-link guests. |
| 2026-11-19 | Added | No | Pending invites: `GET /workspaces/{id}/invites`, `POST /workspaces/{id}/invites/{invite_id}/resend` (rotates the token, restarts the 7 day window) and `DELETE /workspaces/{id}/invites/{invite_id}` (revokes). All admin-only. Accepting a revoked or replaced token returns the same `400` as an unknown token. New column `workspace_invites.revoked_at`. |
| 2026-10-06 | Docs | No | Added missing `GET /workspaces/{workspace_id}/default-schema` (viewer minimum) and `PATCH /workspaces/{workspace_id}/default-schema` (owner-only, `null` clears, no-op on unchanged value) sections. Added the missing Status Codes table to `GET /workspaces/{workspace_id}/security-policy`. Added WebSocket close code `1009` (oversized frame) with reconnect guidance. Removed the unreachable `422` row from `POST /invites/{token}/accept` (`token` is an unconstrained string). Clarified the workspace-scoped redeem route ignores (not rejects) a JSON body, and documented self-transfer as a version-bumping no-op. |
| 2026-09-14 | Contract | No | `POST /workspaces` now enforces the caller's purchased `workspace_slots_total` before creating a workspace, returning `403` with a slot-limit detail when `active_owned_workspace_count >= workspace_slots_total`. |
| 2026-09-14 | Contract | No | `DELETE /workspaces/{workspace_id}` now also sets `deleted_at` and rewrites `slug`/clears `subdomain` on soft-delete, freeing both unique fields for reuse by a future workspace. |
| 2026-09-14 | Contract | No | `GET /workspaces/{workspace_id}/members` now excludes members whose account has been soft-deleted (`User.is_active = false`) even though their membership row still exists. |
| 2026-06-07 | Docs | No | Finished Teams domain-level documentation by replacing the Overview and global Error Codes scaffolds with the domain contract and shared error-shape guidance. |
| 2026-06-07 | Docs | No | Documented `WebSocket /workspaces/{workspace_id}/ws` with token query authentication, accepted credential types, message formats, close codes, rate limiting, and kill-switch behavior. |
| 2026-06-07 | Fixed | No | Corrected workspace creation subdomain guidance to route Team+ allocation through `PATCH /workspaces/{workspace_id}/subdomain`, and removed undocumented `is_active` from the create share-link response example. |
| 2026-06-07 | Docs | No | Documented `POST /workspaces/{workspace_id}/share-links/{token}/redeem` as a workspace-qualified, header-only compatibility redemption route with workspace-token matching, idempotency, active-workspace, and response-token handling. |
| 2026-06-07 | Docs | No | Documented `POST /share-links/{token}/redeem` as a public token-based share-link redemption route with idempotency, guest-session resume, active-workspace, and response-token handling. |
| 2026-06-07 | Fixed | No | Made `POST /workspaces/{workspace_id}/transfer-ownership` require workspace-scoped credentials and locked active-workspace owner/member revalidation before transfer. |
| 2026-06-07 | Fixed | No | Made `DELETE /workspaces/{workspace_id}/share-links/{token}` revalidate active workspace/admin authority under lock before revoking links and guest sessions. |
| 2026-06-07 | Fixed | No | Made `GET /workspaces/{workspace_id}/share-links` revalidate active workspace/admin authority under lock before returning sensitive share-link tokens. |
| 2026-06-07 | Fixed | No | Made `POST /workspaces/{workspace_id}/share-links` revalidate active workspace/admin authority under lock before insert, and made share-link redemption/session validation require the linked workspace to remain active. |
| 2026-06-06 | Fixed | No | Made `DELETE /workspaces/{workspace_id}/leave` require workspace-scoped membership and serialize owner-leave decisions so concurrent owners cannot leave a workspace ownerless. |
| 2026-06-06 | Fixed | No | Made `DELETE /workspaces/{workspace_id}/members/{target_user_id}` revalidate locked actor/target roles at deletion time, stop depending on route-level target-role reads, and documented the route contract. |
| 2026-06-06 | Fixed | No | Made `PATCH /workspaces/{workspace_id}/members/{target_user_id}` revalidate locked actor/target roles at mutation time, return `404` when no row is updated, and documented the route contract. |
| 2026-06-06 | Fixed | No | Enforced the 3-character minimum for auto-allocated workspace subdomains in both owner patch and billing-upgrade allocation paths. |
| 2026-06-06 | Fixed | No | Added a workspace-member uniqueness invariant and serialized invite acceptance to prevent duplicate membership rows during concurrent invite acceptance. |
| 2026-06-06 | Fixed | No | Removed the obsolete invite-acceptance email-verification override; invite acceptance now explicitly requires an already verified account session. |
| 2026-06-06 | Fixed | No | Prevented `POST /invites/{token}/accept` from accepting invites into inactive workspaces, rejected API keys/selected-workspace tokens for invite acceptance, and documented the route contract. |
| 2026-06-06 | Fixed | No | Mapped workspace invite member-limit failures to explicit `403` responses, made post-commit invite email enqueue failures non-fatal, and documented `POST /workspaces/{workspace_id}/invite`. |
| 2026-06-06 | Fixed | No | Prevented `GET /workspaces/{workspace_id}/members` from returning member rows for inactive workspaces, including share-link guest sessions, and documented the route contract. |
| 2026-06-06 | Fixed | No | Reused the canonical 48-character DNS-safe workspace subdomain allocator during billing upgrades and rejected workspace-scoped JWTs on account-level workspace listing/creation routes. |
| 2026-06-06 | Fixed | No | Documented and enforced `DELETE /workspaces/{workspace_id}` as a current-owner workspace lifecycle mutation, allowing same-workspace owner API keys for CLI use while preventing former creators or cross-workspace credentials from deleting. |
| 2026-06-05 | Fixed | No | Made `GET /workspaces/{workspace_id}/resolve` read-only and moved automatic subdomain allocation to owner-only `PATCH /workspaces/{workspace_id}/subdomain` with a 48-character product subdomain cap, post-sanitization custom validation, and DNS-safe collision handling. |
| 2026-06-05 | Fixed | No | Documented and enforced `POST /workspaces` as an interactive access-token route so workspace-scoped API keys cannot create account workspaces. |
| 2026-06-05 | Fixed | No | Documented `GET /workspaces` as an interactive access-token route and clarified that workspace-scoped API keys cannot enumerate account workspaces. |
| 2026-11-19 | Contract | No | Workspace, member, invite and share-link routes declare response schemas. Wire shapes unchanged. |
