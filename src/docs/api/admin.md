# Admin API Documentation

## Overview

The Admin domain is the superadmin control panel for platform-wide operations. It exposes routes for managing users, workspaces, connections, billing, migrations, feature flags, rate limits, diagnostics, and system settings. Every route in this domain is restricted to accounts with `is_superadmin = true`. Regular authenticated users receive `403 Forbidden` on every route here, regardless of workspace membership or role.

### Base URL

```txt
/api/v1/admin
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. The token must belong to a superadmin user (`is_superadmin = true`). Non-superadmin tokens return `403` regardless of any other permission.

Impersonation tokens cannot be used to call admin routes — they are generated with `is_superadmin: false`.

### Headers

| Header | Required | Description |
| --- | --- | --- |
| `Authorization` | Yes | `Bearer <token>` — superadmin token only |
| `Content-Type` | Yes (mutations) | `application/json` |

### Error Codes

These codes may appear on any route in this domain.

| Code | HTTP | When |
| --- | --- | --- |
| `forbidden` | 403 | Caller is authenticated but is not a superadmin. |
| `token_expired` | 401 | Access token has expired. Refresh and retry. |
| `token_invalid` | 401 | Token is malformed, revoked, or wrong type. Re-authenticate. |
| `not_found` | 404 | Resource does not exist. |
| `validation_error` | 422 | Pydantic field validation failure. See `detail` for field information. |
| `bad_request` | 400 | Request violates a business rule. See `detail` for specifics. |
| `rate_limited` | 429 | Too many requests. Destructive admin routes (`DELETE /admin/users/{id}`, `DELETE /admin/workspaces/{id}`, `DELETE /admin/connections/{id}`, `POST /admin/users/bulk/ban`, `POST /admin/temp-users`, `POST /admin/migrations/{id}/force-apply`) and diagnostics (`GET /admin/diagnostics`) are rate-limited with `10/minute` or `30s` per-admin cooldown. |
| `internal_error` | 500 | Unexpected server error. Do not retry automatically. |

---

## GET /users

List all users across the platform with optional filters.

### Frontend intent

Used on the admin user list view to browse, search, and filter all registered accounts.

### Authentication

Bearer token — superadmin only.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `search` | string | No | — | ILIKE match against `email` and `full_name` |
| `is_active` | boolean | No | — | Filter by active status |
| `limit` | integer | No | Max 200, default 50 | Page size |
| `offset` | integer | No | Min 0, default 0 | Pagination offset |

### Response

Status: `200`

```json
{
  "users": [
    {
      "id": "uuid",
      "email": "user@example.com",
      "full_name": "Jane Doe",
      "is_active": true,
      "is_verified": true,
      "is_superadmin": false,
      "created_at": "2025-01-15T10:30:00Z"
    }
  ],
  "total": 142,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `users` | array | Page of user summaries |
| `total` | integer | Total matching users across all pages |
| `limit` | integer | The limit applied to this response |
| `offset` | integer | The offset applied to this response |

### Backend behavior

- Applies ILIKE search with `%` wildcards against email and full_name. Special characters `%`, `_`, `\` are escaped before search.
- Returns users ordered by `created_at` descending.

### Frontend behavior

- Use `total`, `limit`, and `offset` to build pagination controls.
- Do not derive page count from the array length — use `total`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `422` | Query parameter validation failure. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /users/{target_user_id}

Get detailed information for a single user by ID.

### Frontend intent

Used on the admin user detail page to display a user's full profile and account state.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `target_user_id` — UUID of the user.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "email": "user@example.com",
  "full_name": "Jane Doe",
  "is_active": true,
  "is_verified": true,
  "is_superadmin": false,
  "preferences": { "theme": "system", "default_schema": "public", "query_limit": 1000, "auto_save_queries": true, "show_row_counts": true, "notifications": { "email": true, "in_app": true, "security_alerts": true, "team_activity": true, "schema_migrations": true, "backup_alerts": true, "billing_alerts": true, "platform_updates": true } },
  "workspace_memberships": [
    {
      "workspace_id": "uuid",
      "name": "Acme Corp",
      "role": "owner",
      "billing_tier": "business"
    }
  ],
  "created_at": "2025-01-15T10:30:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Stable user identifier. |
| `preferences` | object | The user's preferences in the same closed shape as `GET /users/me/preferences`, complete with defaults. Internal flags kept in the stored document (such as the temporary-user expiry) are not returned. |
| `workspace_memberships` | array | Every workspace the user belongs to. Each entry has `workspace_id`, `name`, `role` (the user's role in that workspace), and `billing_tier` (that workspace's current subscription tier). Empty array if the user belongs to no workspaces. |

### Backend behavior

- Returns `404` if the user does not exist.

### Status Codes

| Code | When |
| --- | --- |
| `200` | User found. |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## PATCH /users/{target_user_id}/ban

Ban or unban a user account.

### Frontend intent

Used to disable or re-enable a user's ability to log in and use the platform.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `ban` | boolean | Yes | — | `true` to ban, `false` to unban |

```json
{
  "ban": true
}
```

### Response

Status: `200`

```json
{
  "banned": true
}
```

### Backend behavior

- Blocked if `target_user_id` equals the calling admin's own ID.
- Blocked if the target user is a superadmin.
- Sets `is_active` to `false` (ban) or `true` (unban) and **bumps `auth_version`** (`auth_version = (auth_version or 0)+1`) so all existing JWTs (access + refresh + share) are revoked immediately — a banned user cannot continue with a pre-ban token until `exp`.
- Written to the audit log as `admin.user_banned` or `admin.user_unbanned`. `bulk_ban` also writes `admin.user_ban_attempt_failed` for skipped superadmin/self/not-found targets.

### Status Codes

| Code | When |
| --- | --- |
| `200` | State updated. |
| `400` | Trying to ban yourself, or target is a superadmin. |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## PATCH /users/{target_user_id}/verify

Force-verify a user's email address.

### Frontend intent

Used to manually mark a user's email as verified, bypassing the normal email confirmation flow.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `target_user_id` — UUID. No body.

### Response

Status: `200`

```json
{
  "verified": true
}
```

### Backend behavior

- Idempotent — if the user is already verified, returns `{ "verified": true }` without writing a new audit entry.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Email is verified (was already verified or just set). |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## DELETE /users/{target_user_id}

Permanently and irreversibly delete a user and all associated data.

### Frontend intent

Used in rare account removal scenarios (GDPR erasure requests, fraud cases). Requires confirmation to prevent accidents.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `confirm_email` | string | Yes | — | Must exactly match the user's email address |

```json
{
  "confirm_email": "user@example.com"
}
```

### Response

Status: `200`

```json
{
  "deleted": true,
  "user_id": "uuid"
}
```

### Backend behavior

- Blocked if `target_user_id` is the calling admin's own ID.
- Blocked if the target user is a superadmin.
- Blocked if the target is a temporary user — use `DELETE /admin/temp-users/{id}` instead.
- **Blocked if the target is the only owner of an active workspace.** Deleting the user removes their memberships, which would leave the workspace with no owner. The `400` message lists the workspace ids. Transfer ownership (`POST /workspaces/{workspace_id}/transfer`) or delete the workspace first. Account self-deletion refuses the same state.
- If `confirm_email` does not match the user's actual email, returns `400`.
- **Before delete**, iterates every `Workspace` where `created_by == target_user_id` and calls `billing_cancel_subscription(immediate=True)` for each — billing subscriptions are cancelled even though the workspace rows cascade-delete (previously subscriptions were leaked).
- Explicitly deletes `ApiKey` rows for the user before `db.delete(user)`; workspace/connection cascades then follow FK `ON DELETE`.
- Hard deletes the user row (workspaces/connections follow FK cascade).
- Written to the audit log with `deleted_email`.

### Frontend behavior

- Show a confirmation dialog that requires the user to type the target email before enabling the submit button.
- This action cannot be undone. Make that clear in the UI.

### Status Codes

| Code | When |
| --- | --- |
| `200` | User deleted. |
| `400` | Trying to delete yourself, target is a superadmin, target is a temp user, target is the only owner of an active workspace, or email confirmation does not match. |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `429` | Rate limited — `10/minute` per IP+user on this route (`@limiter.limit`). |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /users/{target_user_id}/api-keys

List all API keys for a user.

### Frontend intent

Used on the admin user detail page to inspect active and revoked API keys.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `target_user_id` — UUID.

### Response

Status: `200`

```json
{
  "api_keys": [
    {
      "id": "uuid",
      "name": "My Key",
      "preview": "caly_abc...xyz",
      "workspace_id": "uuid",
      "is_active": true,
      "scope": "read",
      "last_used_at": "2025-06-01T08:00:00Z",
      "expires_at": null,
      "created_at": "2025-01-01T00:00:00Z"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `preview` | string | Partial key for display — not the full secret. |
| `scope` | string | Ceiling on what the key may do (`read`, `write`, `admin`). Keys minted before scopes shipped still carry `admin`; see `scripts/audit_api_key_scopes.py` for the audit/downgrade path. |
| `last_used_at` | ISO 8601 UTC string \| null | null if never used. |
| `expires_at` | ISO 8601 UTC string \| null | null if no expiry. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. Empty array if user has no keys. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## DELETE /users/{target_user_id}/api-keys/{key_id}

Revoke a specific API key for any user.

### Frontend intent

Used to disable a compromised or unwanted API key immediately.

### Authentication

Bearer token — superadmin only.

### Request

Path parameters: `target_user_id` — UUID, `key_id` — UUID.

### Response

Status: `200`

```json
{
  "revoked": true
}
```

### Backend behavior

- Idempotent — if the key is already revoked, returns `{ "revoked": true }`.
- Returns `404` if the key does not exist or does not belong to `target_user_id`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Key revoked (or was already revoked). |
| `404` | Key not found or does not belong to this user. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## POST /users/{target_user_id}/impersonate

Generate a short-lived impersonation token to act as another user.

### Frontend intent

Used by support staff to see what a user sees at the account level (their profile, workspace list and onboarding state) when debugging a report. The returned token is used in place of a normal access token. The session is read-only: any `POST`, `PUT`, `PATCH` or `DELETE` made with it is refused.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `target_user_id` — UUID. No body.

### Response

Status: `200`

```json
{
  "token": "eyJ...",
  "user_id": "uuid",
  "expires_at": "2025-06-30T10:45:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `token` | string | JWT access token. Valid for `IMPERSONATION_TOKEN_EXPIRE_MINUTES` (default 15 minutes) from `core/config.py`. |
| `expires_at` | ISO 8601 UTC string | Fixed to `IMPERSONATION_TOKEN_EXPIRE_MINUTES` from issue time — independent of `JWT_ACCESS_TOKEN_EXPIRE_MINUTES`. |

### Backend behavior

- Blocked if the target user is a superadmin.
- The token carries `impersonated_by: <admin_user_id>` in its claims, and it is account-level (`workspace_id: null`), so it cannot reach any workspace's data.
- Authentication reads the claim on every request. An impersonated session may only use `GET`, `HEAD` and `OPTIONS`; anything else returns `403` with `code: IMPERSONATION_READ_ONLY`. This covers account deletion, logout-everywhere and profile changes, on every route, with no per-route opt-in. A malformed `impersonated_by` claim is a `401`, not a normal session.
- Every request made with the token is logged as `impersonation.request` with the admin id, the user id, the method and the path.
- TTL is `IMPERSONATION_TOKEN_EXPIRE_MINUTES` (default 15 minutes) from `core/config.py:135` — no longer `min(JWT_ACCESS_TOKEN_EXPIRE_MINUTES, 15)`. Changing the platform JWT expiry does not silently change impersonation TTL.
- Written to the audit log as `admin.user_impersonated`.
- Impersonation is account-level and read-only. To help with a workspace, support uses an owner-approved support session instead, and to fix an account it uses account recovery. See `support.md`.

### Frontend behavior

- Do not store this token in long-lived storage. Use it for a single session.
- Show a persistent "viewing as <user>, read-only" banner. A write attempt returns `403 IMPERSONATION_READ_ONLY`; do not offer write actions in this mode.
- The impersonation session will expire in at most 15 minutes — inform the support user.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Token generated. |
| `400` | Target user is a superadmin — impersonation blocked. |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /users/{user_id}/export

Export all data for a user (GDPR compliance).

### Frontend intent

Used to fulfil GDPR data export requests. Returns a complete snapshot of the user's data.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `user_id` — UUID.

### Response

Status: `200`

```json
{
  "user": {
    "id": "uuid",
    "email": "user@example.com",
    "full_name": "Jane Doe",
    "created_at": "2025-01-01T00:00:00Z",
    "is_verified": true
  },
  "workspaces": [
    {
      "id": "uuid",
      "name": "My Workspace",
      "role": "owner",
      "tier": "business"
    }
  ],
  "connections": [
    {
      "id": "uuid",
      "name": "prod-db",
      "cloud_provider": "neon",
      "workspace_id": "uuid"
    }
  ],
  "invoices": [
    {
      "id": "uuid",
      "number": "INV-0001",
      "status": "paid",
      "total_minor": 4900,
      "currency": "USD",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ],
  "payments": [
    {
      "id": "uuid",
      "invoice_id": "uuid",
      "amount_minor": 4900,
      "currency": "USD",
      "status": "successful",
      "provider": "flutterwave"
    }
  ],
  "backups": [
    {
      "id": "uuid",
      "workspace_id": "uuid",
      "status": "completed",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ],
  "notifications": [
    {
      "id": "uuid",
      "kind": "admin_diagnostic_success",
      "title": "Diagnostic finished",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ],
  "audit_logs": [
    {
      "action": "admin.user_banned",
      "resource_type": "user",
      "resource_id": "uuid",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ],
  "audit_logs_truncated": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspaces` | array | Owned workspaces include `name` and `tier` (sourced from that workspace's `billing_tier`). Non-owned memberships have `name` and `tier` as `null`. Every key is always present. |
| `invoices` | array | All invoices for workspaces owned or membered by this user (via `Invoice.workspace_id`). |
| `payments` | array | All payments linked to those invoices (`BillingPayment.invoice_id`). |
| `backups` | array | Up to 500 `BackupRecord` rows of the workspaces above. |
| `notifications` | array | Up to 500 `Notification` rows for the user. |
| `audit_logs_truncated` | boolean | `true` if the user has more than 1000 audit log entries — only the first 1000 are returned. |

### Backend behavior

- Includes `invoices`/`payments`/`backups`/`notifications` sections beyond workspaces/connections. The response contract now declares them (it used to drop them, so they never reached the caller). Each billing/backups/notifications section is capped at 500 rows; a database failure in a section is logged as a warning and that section returns `[]` rather than failing the whole export. Connections carry `cloud_provider` (the old `type` key never existed on the record, so any export with a connection failed with `500`).
- Written to the audit log as `admin.user_data_exported`.
- Audit log export is capped at 1000 entries (`audit_logs_truncated` signals truncation).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Export complete. |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `400` | `ADMIN_REQUEST_INVALID`: The request failed validation; the reason is in `message`. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /temp-users

List all temporary users.

### Frontend intent

Used on the admin temporary users panel to see all active demo/test accounts.

### Authentication

Bearer token — superadmin only.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | Max 200, default 50 | — |
| `offset` | integer | No | Min 0, default 0 | — |

### Response

Status: `200`

```json
{
  "temp_users": [
    {
      "id": "uuid",
      "email": "caly_abc12345@temporary.internal",
      "full_name": "Demo User 3f9a1b",
      "fake_tier": "team",
      "expires_at": "2025-07-15T23:59:59Z",
      "is_active": true
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `expires_at` | ISO 8601 UTC string \| null | null if the user has no `temp_user_expires_at` preference set. |
| `fake_tier` | string | Resolved by looking up the `billing_tier` of the workspace owned by this temp user, not a column on the user itself. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. Empty array if none exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /temp-users

Create a temporary user with a fake tier for testing or demo purposes.

### Frontend intent

Used to provision demo accounts for sales calls or QA testing without creating real billing relationships.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `fake_tier` | string | Yes | One of: `explorer`, `team`, `business`, `enterprise` | Tier the user will see |
| `expires_in_days` | integer | Yes | 1–30 | Days until account expires. Hard max is 30. |
| `email` | string | No | Valid email, must start with `caly_` | Auto-generated if omitted |
| `full_name` | string | No | — | Auto-generated if omitted |

```json
{
  "fake_tier": "team",
  "expires_in_days": 7,
  "email": "caly_demo_customer@temporary.internal",
  "full_name": "Demo Customer"
}
```

### Response

Status: `201`

```json
{
  "user_id": "uuid",
  "email": "caly_demo_customer@temporary.internal",
  "workspace_id": "uuid",
  "fake_tier": "team",
  "expires_at": "2025-07-07T23:59:59Z",
  "is_temporary": true
}
```

### Backend behavior

- Auto-generates email as `caly_<8 hex chars>@temporary.internal` if not provided.
- Custom emails must start with `caly_` — returns `400` otherwise.
- Expiry is set to 23:59:59 UTC on the last day of the window.
- Creates a default workspace for the temp user automatically, and sets that workspace's `billing_tier` to `fake_tier`. The temp `User` row itself has no tier of its own — `fake_tier` in the response is always the auto-created workspace's `billing_tier`.
- Account is auto-verified and active immediately.
- Written to the audit log as `admin.temp_user_created`.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Temp user created. |
| `400` | Custom email does not start with `caly_`. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `422` | `expires_in_days` out of range or `fake_tier` invalid. |
| `429` | Rate limited — `10/minute` on `POST /admin/temp-users`. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## DELETE /temp-users/{temp_user_id}

Delete a temporary user and all their owned workspaces immediately.

### Frontend intent

Used to clean up demo accounts early, or on expiry enforcement.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `temp_user_id` — UUID.

### Response

Status: `200`

```json
{
  "deleted": true,
  "user_id": "uuid"
}
```

### Backend behavior

- Returns `400` if `temp_user_id` refers to a non-temporary user — use `DELETE /admin/users/{id}` instead.
- Deletes the user and all workspaces they own (explicitly deletes `ApiKey` + `Connection` rows for the user before `User` delete; remaining cascades follow FK `ON DELETE`).
- Password for temp users is an Argon2 hash of a random 32-byte token (not plaintext `"temporary-user"`).
- Written to the audit log as `admin.temp_user_deleted`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Deleted. |
| `400` | User is not a temporary user. |
| `404` | Temp user does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /workspaces

Search and list workspaces across the platform, newest first.

### Frontend intent

Use it on the admin workspace finder so staff can reach a workspace without already knowing its id. Link each row to `GET /workspaces/{workspace_id}`.

### Authentication

Bearer token, superadmin only.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `search` | string | No | 1 to 100 chars | Matches workspace `name` or `slug` |
| `is_active` | boolean | No | | Filter by active flag |
| `needs_owner` | boolean | No | default `false` | `true` shows only active workspaces with no active owner: nobody holds the owner role, or the owner's account is deactivated or deleted. Use it as the "fix these" list. |
| `limit` | integer | No | 1 to 100, default 50 | Page size |
| `offset` | integer | No | Min 0, default 0 | Pagination offset |

### Response

Status: `200`

```json
{
  "workspaces": [
    {
      "id": "uuid",
      "name": "Acme",
      "slug": "acme",
      "tier": "team",
      "is_active": true,
      "created_at": "2026-06-01T12:00:00+00:00"
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspaces` | array | Page of workspace summaries |
| `total` | integer | Matches across all pages |
| `limit`, `offset` | integer | The values applied |

### Backend behavior

- Ordered by `created_at` descending, then `id`, so pages do not shift.
- `search` is a case-insensitive substring match. `%`, `_` and `\` are escaped, so they match themselves. A search runs a sequential scan, so keep it for support lookups, not for polling.
- Includes inactive (soft-deleted) workspaces unless `is_active` is set.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `422` | A query parameter failed validation (`limit` outside 1 to 100, negative `offset`, empty or over-long `search`, malformed UUID). |

---

## GET /connections

Search and list connections across the platform, newest first. It never returns the connection URL, credentials or certificates.

### Frontend intent

Use it on the admin connection finder. Link each row to `GET /connections/{connection_id}`. Filter by `workspace_id` to list one workspace's connections.

### Authentication

Bearer token, superadmin only.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `search` | string | No | 1 to 100 chars | Matches connection `name` |
| `workspace_id` | UUID | No | | Only this workspace's connections |
| `is_active` | boolean | No | | Filter by active flag |
| `limit` | integer | No | 1 to 100, default 50 | Page size |
| `offset` | integer | No | Min 0, default 0 | Pagination offset |

### Response

Status: `200`

```json
{
  "connections": [
    {
      "id": "uuid",
      "name": "prod",
      "workspace_id": "uuid",
      "cloud_provider": "aws_rds",
      "status": "active",
      "lifecycle_state": "ready",
      "is_active": true,
      "created_at": "2026-06-02T09:00:00+00:00"
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `connections[].status` | string | `active`, `sleeping`, `unreachable` or `degraded` |
| `connections[].lifecycle_state` | string | `ready` or `baseline_required` |
| `total` | integer | Matches across all pages |

### Backend behavior

- Ordered by `created_at` descending, then `id`.
- `search` is a case-insensitive substring match. `%`, `_` and `\` are escaped, so they match themselves. A search runs a sequential scan, so keep it for support lookups, not for polling.
- Only list columns are selected; the encrypted URL and CA bundle are not read into the response.
- Includes inactive connections unless `is_active` is set.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `422` | A query parameter failed validation (`limit` outside 1 to 100, negative `offset`, empty or over-long `search`, malformed UUID). |

---

## GET /migrations

Search and list migration records across the platform, newest first. SQL bodies are not returned; use `GET /migrations/{migration_id}` for one record.

### Frontend intent

Use it to find a migration by version or label, or to browse a connection's history during support. Link each row to `GET /migrations/{migration_id}`.

### Authentication

Bearer token, superadmin only.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `search` | string | No | 1 to 100 chars | Matches `version` or `label` |
| `workspace_id` | UUID | No | | Only this workspace |
| `connection_id` | UUID | No | | Only this connection |
| `applied` | boolean | No | | `true` for applied, `false` for pending |
| `limit` | integer | No | 1 to 100, default 50 | Page size |
| `offset` | integer | No | Min 0, default 0 | Pagination offset |

### Response

Status: `200`

```json
{
  "migrations": [
    {
      "id": "uuid",
      "workspace_id": "uuid",
      "connection_id": "uuid",
      "version": "20261119120000",
      "label": "add orders",
      "status": "pending",
      "applied": false,
      "is_baseline": false,
      "created_at": "2026-11-19T12:00:00+00:00"
    }
  ],
  "total": 1,
  "limit": 50,
  "offset": 0
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `migrations[].status` | string | The same value as `status` on the migration detail: `rolled_back` when it was rolled back, otherwise its execution status |
| `total` | integer | Matches across all pages |

### Backend behavior

- Ordered by `created_at` descending, then `id`.
- `search` is a case-insensitive substring match. `%`, `_` and `\` are escaped, so they match themselves. A search runs a sequential scan, so keep it for support lookups, not for polling.
- `up_sql`, `down_sql` and errors are not part of the list item.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `422` | A query parameter failed validation (`limit` outside 1 to 100, negative `offset`, empty or over-long `search`, malformed UUID). |

---

## GET /workspaces/{workspace_id}

Get details for any workspace, including who owns it.

### Frontend intent

Used on the admin workspace detail page. Staff see the owner, with a link to `/admin/users/{owner.user_id}`, so transfers, billing questions and support requests do not start with searching users one by one. `GET /admin/workspaces` stays lean and does not include the owner.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `workspace_id` — UUID.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "name": "Acme Data",
  "is_active": true,
  "tier": "team",
  "created_at": "2026-06-01T12:00:00+00:00",
  "owner": {
    "user_id": "uuid",
    "full_name": "Ada Lovelace",
    "email": "ada@example.com",
    "is_active": true
  },
  "owner_status": "ok",
  "member_count": 12,
  "member_limit": 50
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `owner` | object or `null` | The workspace's owner. `null` only when the workspace has no member with the `owner` role at all, which the console should flag as a problem. |
| `owner_status` | string | `ok`, `owner_inactive` (the owner's account is off) or `no_owner` (nobody holds the role). Branch on this instead of inferring it from `owner`. |
| `owner.is_active` | boolean | `false` when the owner's account is deactivated or deleted. Check it: an inactive owner is also a problem. |
| `member_count` | integer | Members whose accounts are active. Pending invites are not counted. |
| `member_limit` | integer or `null` | The tier's `workspace_members` allowance. `null` if the tier has none. |

### Backend behavior

- The owner is the oldest-joined member with the `owner` role, preferring one whose account is active. If the only owner's account is deactivated or deleted, that owner is still returned with `is_active: false` so staff can see the problem. A deleted account shows its anonymised email.
- Only the owner is returned. Other members are counted, not listed.
- The response includes the owner's email, so every call is written to the audit log as `admin.workspace_viewed` with the superadmin and the workspace id. It is recorded at platform level and does not appear in the workspace's own audit log.

### Frontend behavior

- Show `member_count` against `member_limit`. If `member_count` is at or above the limit, flag it.
- Flag any `owner_status` other than `ok`, and offer "Restore owner" through `POST /workspaces/{workspace_id}/transfer`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Workspace found. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## PATCH /workspaces/{workspace_id}/subdomain

Set or re-allocate a workspace's subdomain on the customer's behalf. This is the only way to change a subdomain after it was first set: workspace owners can set it once and are then told to contact support.

### Frontend intent

Used from the operator console when a customer asks support to change their subdomain, for example after a rebrand.

### Authentication

Bearer token, superadmin only.

### Backend behavior

- Locks the workspace row, so two operators cannot race.
- `subdomain: null` re-allocates from the workspace name with the same allocator billing uses. A string is sanitized (lower-case letters, digits and hyphens, 3 to 48 characters).
- Reserved labels (`www`, `api`, `admin`, `login`, `status`, `calyphant` and others) and labels another workspace already holds are refused with `400`.
- There is no tier check: support can set one on any workspace.
- The old label is released. Nothing redirects it, so links using it stop working.
- Writes an `admin.workspace_subdomain_update` audit entry with the old and new label and the `reason`.
- Rate limited to 30 requests per minute.

### Request

Path parameters:

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `workspace_id` | UUID string | Yes | Active workspace. |

Body:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `subdomain` | string or `null` | No | 3 to 48 characters | `null` or omitted allocates from the name. |
| `reason` | string | Yes | 3 to 500 characters | Stored in the audit log. |

```json
{
  "subdomain": "acme-studio",
  "reason": "Customer rebranded, ticket 4821"
}
```

### Response

Status: `200`

```json
{
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "subdomain": "acme-studio",
  "previous_subdomain": "acme"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | The workspace changed. |
| `subdomain` | string | The label now in use. |
| `previous_subdomain` | string or `null` | The label it replaced, `null` if there was none. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | The subdomain was changed. |
| `400` | The label is invalid after sanitizing, reserved, or already used. `detail` says which. |
| `401` | Authorization header is missing, expired, invalid or revoked. |
| `403` | Caller is not a superadmin. |
| `404` | Workspace does not exist or is inactive. |
| `422` | `reason` is missing or outside 3 to 500 characters, or `subdomain` is outside 3 to 48 characters. |
| `429` | Rate limit exceeded. |

---

## DELETE /workspaces/{workspace_id}

Force-delete a workspace regardless of ownership.

### Frontend intent

Used to remove workspaces as part of fraud response, GDPR erasure, or billing enforcement.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `confirm_name` | string | Yes | — | Must exactly match the workspace name |

```json
{
  "confirm_name": "Acme Corp"
}
```

### Response

Status: `200`

```json
{
  "deleted": true,
  "workspace_id": "uuid"
}
```

### Backend behavior

- If `confirm_name` does not match the workspace name, returns `400`.
- Attempts to cancel the workspace's subscription before deletion. If cancellation fails, the failure is logged as a warning and deletion proceeds.
- Hard deletes the workspace row. Cascades per DB FK rules.
- Written to the audit log as `admin.workspace_deleted`.

### Frontend behavior

- Show a confirmation dialog requiring the admin to type the workspace name before enabling submit.
- This action cannot be undone.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Workspace deleted. |
| `400` | Name confirmation does not match. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `429` | Rate limited — `10/minute` on `DELETE /admin/workspaces/{id}`. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## POST /workspaces/{workspace_id}/transfer

Transfer workspace ownership to another user.

### Frontend intent

Used when account ownership needs to change — e.g. a user leaves an organisation and the workspace must be reassigned.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `new_owner_id` | UUID string | Yes | — | Must be an existing user |

```json
{
  "new_owner_id": "uuid"
}
```

### Response

Status: `200`

```json
{
  "workspace_id": "uuid",
  "new_owner_id": "uuid",
  "new_owner_email": "newowner@example.com",
  "previous_owner": {
    "user_id": "uuid",
    "full_name": "Ada Lovelace",
    "email": "ada@example.com",
    "is_active": true
  },
  "restored": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `previous_owner` | object or `null` | The owner before the call, so staff can confirm who lost the role. `null` when the workspace had no owner. |
| `restored` | boolean | `true` when the workspace had no owner and the new owner was simply promoted. |

### Backend behavior

- **Doubles as the repair for an ownerless workspace.** If nobody holds the owner role there is no one to demote, so the new owner is promoted and `restored` is `true`. The audit action is then `admin.workspace_owner_restored`.
- The new owner must already be a member of the workspace and have an active account. Otherwise `400`.
- **Resolves live owner** via `select(WorkspaceMember.user_id where role=="owner")` falling back to `Workspace.created_by` — not just `created_by` (which is stale after a prior transfer).
- Returns `400` if `new_owner_id` is already the live workspace owner.
- Returns `404` if the workspace or the new owner user does not exist.
- Delegates to the teams service `transfer_workspace_ownership` with the live `current_owner_id`.
- Written to the audit log as `admin.workspace_ownership_transferred`, or `admin.workspace_owner_restored` for a repair.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Ownership transferred. |
| `400` | `new_owner_id` is already the owner, is not a member of the workspace, or has an inactive account. |
| `404` | Workspace or new owner user not found. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /workspaces/{workspace_id}/export

Export all data for a workspace (GDPR compliance).

### Frontend intent

Used to fulfil GDPR data export requests at the workspace level.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `workspace_id` — UUID.

### Response

Status: `200`

```json
{
  "workspace": {
    "id": "uuid",
    "name": "Acme Corp",
    "tier": "team",
    "created_at": "2025-01-01T00:00:00Z"
  },
  "connections": [
    {
      "id": "uuid",
      "name": "prod-db",
      "cloud_provider": "neon"
    }
  ],
  "invoices": [
    {
      "id": "uuid",
      "number": "INV-0001",
      "status": "paid",
      "total_minor": 4900,
      "currency": "USD",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ],
  "payments": [
    {
      "id": "uuid",
      "invoice_id": "uuid",
      "amount_minor": 4900,
      "currency": "USD",
      "status": "successful",
      "provider": "flutterwave"
    }
  ],
  "backups": [
    {
      "id": "uuid",
      "status": "completed",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ],
  "notifications": [
    {
      "id": "uuid",
      "kind": "backup_completed",
      "title": "Backup completed",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ],
  "audit_logs": [
    {
      "action": "admin.workspace_deleted",
      "user_id": "uuid",
      "resource_type": "workspace",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ],
  "audit_logs_truncated": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `invoices` | array | `Invoice` rows where `workspace_id == workspace_id`. |
| `payments` | array | `BillingPayment` rows linked to those invoices. |
| `backups` | array | Up to 500 `BackupRecord` rows for the workspace. |
| `notifications` | array | Up to 500 notifications scoped to the workspace. |
| `audit_logs_truncated` | boolean | `true` if the workspace has more than 1000 audit entries — only the first 1000 are included. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Export complete. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `400` | `ADMIN_REQUEST_INVALID`: The request failed validation; the reason is in `message`. |

---

## GET /workspaces/{workspace_id}/ai-credits

Get the AI credit balance breakdown for a workspace.

### Frontend intent

Used to inspect credit allocation and remaining balances per bucket on the admin workspace detail page.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `workspace_id` — UUID.

### Response

Status: `200`

```json
{
  "workspace_id": "uuid",
  "monthly_remaining": 50000,
  "paid_refill_remaining": 10000,
  "rollover_remaining": 2000,
  "admin_grant_remaining": 5000,
  "total_remaining": 67000
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `monthly_remaining` | integer | Credits left from the monthly allowance. Values are in credits (not cents). |
| `paid_refill_remaining` | integer | Credits left from paid refills. |
| `rollover_remaining` | integer | Credits carried over from the previous period. |
| `admin_grant_remaining` | integer | Credits left from admin grants. |
| `total_remaining` | integer | Sum of the four balances above. |
| `total_remaining` | integer | Sum of all four buckets. Use this for a single balance display. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Balance returned. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `400` | `ADMIN_REQUEST_INVALID`: The request failed validation; the reason is in `message`. |

---

## POST /workspaces/{workspace_id}/ai-credits/grant

Grant AI credits to a workspace.

### Frontend intent

Used to manually top up a workspace's AI credits as a support action or promotional grant.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `quantity` | integer | Yes | Must be > 0 | Credits to grant |
| `reason` | string | Yes | Min 10 chars | Audit trail reason |

```json
{
  "quantity": 10000,
  "reason": "Compensating for service disruption on 2025-06-28"
}
```

### Response

Status: `201`

```json
{
  "grant_id": "uuid",
  "quantity_granted": 10000,
  "expires_at": null,
  "workspace": {
    "id": "uuid",
    "name": "Acme Data",
    "owner": {
      "user_id": "uuid",
      "full_name": "Ada Lovelace",
      "email": "ada@example.com",
      "is_active": true
    }
  }
}
```

`workspace` names the workspace and its owner (`null` if it has none), so staff can confirm they credited the right one.

| Field | Type | Notes |
| --- | --- | --- |
| `expires_at` | ISO 8601 UTC string \| null | null if the grant does not expire. |

### Backend behavior

- Stored as a `manual_adjustment` grant (the only operator type the table accepts). It is counted in the workspace balance and spent after the monthly allocation and before paid refills.
- Written to the audit log as `admin.ai_credit_grant`.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Credits granted. |
| `400` | `quantity` is not positive. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `422` | Validation failure. |

---

## POST /workspaces/{workspace_id}/ai-credits/deduct

Deduct AI credits from a workspace.

### Frontend intent

Used to correct a credit balance — e.g. reversing an erroneous grant.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `quantity` | integer | Yes | Must be > 0 | Credits to deduct |
| `reason` | string | Yes | Min 10 chars | Audit trail reason |

```json
{
  "quantity": 5000,
  "reason": "Reversing erroneous grant from 2025-06-28"
}
```

### Response

Status: `201`

```json
{
  "grant_id": "uuid",
  "quantity_deducted": 5000,
  "new_balance": 62000,
  "workspace": {
    "id": "uuid",
    "name": "Acme Data",
    "owner": {
      "user_id": "uuid",
      "full_name": "Ada Lovelace",
      "email": "ada@example.com",
      "is_active": true
    }
  }
}
```

`workspace` names the workspace and its owner (`null` if it has none), so staff can confirm they debited the right one.

### Backend behavior

- Spends the workspace's unexpired grants (any type, soonest expiry first) under a row lock, one usage ledger entry per grant touched. Returns `400` if the balance is below `quantity`, and spends nothing.
- `grant_id` is the first grant debited.
- Written to the audit log as `admin.ai_credit_deduct`.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Credits deducted. |
| `400` | Insufficient credits or `quantity` not positive. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /workspaces/{workspace_id}/subscription

Get the active subscription for a workspace.

### Frontend intent

Used on the admin workspace detail page to show the current billing plan and period.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `workspace_id` — UUID.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "workspace_id": "uuid",
  "status": "active",
  "plan_code": "team",
  "current_period_start": "2025-06-01T00:00:00Z",
  "current_period_end": "2025-07-01T00:00:00Z",
  "cancel_at_period_end": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `current_period_start` | ISO 8601 UTC string \| null | null if not yet set. |
| `current_period_end` | ISO 8601 UTC string \| null | null if not yet set. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Subscription found. |
| `404` | No active subscription for this workspace. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## DELETE /workspaces/{workspace_id}/subscription

Cancel a workspace's subscription immediately.

### Frontend intent

Used during enforcement actions, fraud response, or billing corrections.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `reason` | string | Yes | Min 10 chars | Reason for cancellation |

```json
{
  "reason": "Fraudulent account — confirmed by fraud team on 2025-06-30"
}
```

### Response

Status: `204` — no body.

### Backend behavior

- Returns `404` if the workspace does not exist.
- Cancels the subscription immediately (not at period end).
- If the billing provider call fails, returns `400` with a support contact message — the subscription is not cancelled.
- Written to the audit log as `admin.subscription_cancelled`.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Cancelled successfully. |
| `400` | Billing provider call failed. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /connections/{connection_id}

Get details for any connection.

### Frontend intent

Used on the admin connection detail page.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `connection_id` — UUID.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "name": "prod-db",
  "type": "postgres",
  "cloud_provider": "aws_rds",
  "status": "active",
  "lifecycle_state": "ready",
  "is_active": true,
  "workspace_id": "uuid",
  "created_by_user_id": "uuid",
  "created_at": "2025-01-01T00:00:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `type` | string | Always `"postgres"`. |
| `cloud_provider` | string | Hosting provider, for example `aws_rds` or `unknown`. |
| `status` | string | `active`, `sleeping`, `unreachable` or `degraded`. |
| `lifecycle_state` | string | `ready` or `baseline_required`. |
| `created_by_user_id` | UUID string \| null | null if the creator is unknown. |
| `created_at` | ISO 8601 UTC string \| null | null if not recorded. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Connection found. |
| `404` | Connection does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## DELETE /connections/{connection_id}

Delete any connection.

### Frontend intent

Used to remove stuck, orphaned, or problematic connections from any workspace.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `confirm_name` | string | Yes | — | Must exactly match the connection name |

```json
{
  "confirm_name": "prod-db"
}
```

### Response

Status: `200`

```json
{
  "deleted": true,
  "connection_id": "uuid"
}
```

### Backend behavior

- If `confirm_name` does not match the connection name, returns `400`.
- Attempts to release any active migration lock on the connection before deletion. If lock release fails, the failure is logged as a warning and deletion proceeds.
- Written to the audit log as `admin.connection_deleted`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Deleted. |
| `400` | Name confirmation does not match. |
| `404` | Connection does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `429` | Rate limited — `10/minute` on `DELETE /admin/connections/{id}`. |

---

## POST /connections/{connection_id}/unlock

Force-release the migration lock on a stuck connection.

### Frontend intent

Used when a migration lock was not released due to a crash or timeout, leaving the connection unable to run new migrations.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `connection_id` — UUID. No body.

### Response

Status: `200`

```json
{
  "connection_id": "uuid",
  "unlocked": true
}
```

### Backend behavior

- Returns `404` if the connection does not exist.
- Calls `release_connection_lock` regardless of whether a lock is currently held — safe to call when no lock exists.
- Written to the audit log as `admin.connection_unlocked`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Lock released. |
| `404` | Connection does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `400` | `ADMIN_REQUEST_INVALID`: The request failed validation; the reason is in `message`. |

---

## GET /migrations/{migration_id}

Get details for any migration record.

### Frontend intent

Used on the admin migration detail page to inspect state and timestamps.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `migration_id` — UUID.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "workspace_id": "uuid",
  "connection_id": "uuid",
  "version": "20250601120000",
  "label": "add_users_table",
  "name": "add_users_table",
  "execution_status": "applied",
  "status": "applied",
  "applied": true,
  "rolled_back": false,
  "rolled_back_at": null,
  "applied_at": "2025-06-01T12:00:00Z",
  "created_at": "2025-05-30T09:00:00Z",
  "error": null,
  "has_rollback_sql": true,
  "is_baseline": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string | Owning workspace. |
| `version` | string | Migration version (ordering identity). |
| `label` | string | Human-readable label. `name` is a legacy alias of `label`. |
| `execution_status` | enum string | Canonical status from the migration domain: `superseded`, `skipped`, `applied`, `failed`, `pending`. Same helper as workspace surfaces. |
| `status` | enum string | `rolled_back` when `rolled_back_at` is set, else equal to `execution_status`. Kept for back-compat. |
| `rolled_back` | boolean | `true` when `rolled_back_at` is set. |
| `rolled_back_at` | ISO 8601 UTC string \| null | null unless rolled back. |
| `applied_at` | ISO 8601 UTC string \| null | null if not yet applied. |
| `error` | string \| null | Last apply/rollback failure, if any. |
| `has_rollback_sql` | boolean | `true` when `down_sql` is present. Never exposes the SQL itself. `true` → use workspace rollback; `false` → admin rollback may apply. |
| `is_baseline` | boolean | `true` for the lineage anchor, which can never be rolled back. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Migration found. |
| `404` | Migration does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /migrations/{migration_id}/rollback

Mark an informational migration record as rolled back without executing SQL.

> Scope guard: this endpoint never executes target-database SQL. Records with
> executable `down_sql` must go through the workspace rollback endpoint
> (`POST /migrations/{connection_id}/{migration_id}/rollback`), which runs
> `down_sql` under lease + governance. Admin rollback is restricted to
> informational records without executable rollback SQL (e.g. orphaned
> restore markers). Baseline records are always rejected.

### Frontend intent

Used only for orphaned informational records that have no executable rollback SQL. For any record with `down_sql`, use the workspace rollback flow instead.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `reason` | string | Yes | Min 10 chars | Reason for rollback |

```json
{
  "reason": "Applied to wrong connection — rolling back to reapply correctly"
}
```

### Response

Status: `200`

```json
{
  "migration_id": "uuid",
  "rolled_back": true,
  "rolled_back_at": "2025-06-30T14:00:00Z"
}
```

### Backend behavior

- Returns `400` if the migration is not currently applied.
- Returns `400` if the migration has already been rolled back.
- Returns `400` if the migration has executable `down_sql` — use the workspace rollback endpoint so SQL runs under lease and governance.
- Returns `400` for baseline records — the lineage anchor cannot be rolled back.
- Otherwise sets `applied = false`, records `rolled_back_at` plus `admin_rollback_reason/actor_id` in `meta` with `admin_rollback_no_sql_executed: true`.
- Written to the audit log as `admin.migration_rollback`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rolled back. |
| `400` | Migration is not applied, is already rolled back, has executable `down_sql` (use workspace rollback), or is a baseline record. |
| `404` | Migration does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /migrations/{migration_id}/force-apply

Force-apply a migration that was blocked.

### Frontend intent

Used when a migration is stuck in a blocked state and needs to be marked as applied after manual intervention.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `reason` | string | Yes | Min 10 chars | Reason for force-apply |

```json
{
  "reason": "SQL manually applied during emergency maintenance — marking record as applied"
}
```

### Response

Status: `200`

```json
{
  "migration_id": "uuid",
  "force_applied": true
}
```

### Backend behavior

- Returns `400` if the migration is already applied.
- Sets `applied = true` and records `applied_at`.
- Written to the audit log as `admin.migration_force_applied`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Force-applied. |
| `400` | Migration is already applied. |
| `404` | Migration does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `429` | Rate limited — `10/minute` on `POST /admin/migrations/{id}/force-apply`. |

---

## GET /invoices

List all invoices across all workspaces.

### Frontend intent

Used on the admin billing overview page to browse platform-wide invoice history.

### Authentication

Bearer token — superadmin only.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | Max 500, default 100 | — |
| `offset` | integer | No | Min 0, default 0 | — |

### Response

Status: `200`

```json
{
  "invoices": [
    {
      "id": "uuid",
      "workspace_id": "uuid",
      "invoice_number": "INV-0042",
      "amount_cents": 4900,
      "currency": "USD",
      "status": "paid",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string \| null | null if the invoice has no workspace association. |
| `amount_cents` | integer | Amount in the smallest currency unit (cents for USD). |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /invoices/{invoice_id}

Get details for a specific invoice.

### Frontend intent

Used on the admin invoice detail page.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `invoice_id` — UUID.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "workspace_id": "uuid",
  "invoice_number": "INV-0042",
  "amount_cents": 4900,
  "currency": "USD",
  "status": "paid",
  "created_at": "2025-06-01T00:00:00Z",
  "paid_at": "2025-06-01T00:05:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `paid_at` | ISO 8601 UTC string \| null | null if not yet paid. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Invoice found. |
| `404` | Invoice does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /payments

List all payments across all workspaces.

### Frontend intent

Used on the admin billing overview page to browse platform-wide payment history.

### Authentication

Bearer token — superadmin only.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `limit` | integer | No | Max 500, default 100 | — |
| `offset` | integer | No | Min 0, default 0 | — |

### Response

Status: `200`

```json
{
  "payments": [
    {
      "id": "uuid",
      "workspace_id": "uuid",
      "amount_cents": 4900,
      "currency": "USD",
      "status": "successful",
      "provider": "flutterwave",
      "created_at": "2025-06-01T00:00:00Z"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string \| null | null if workspace resolution was not possible. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /payments/{payment_id}

Get details for a specific payment.

### Frontend intent

Used on the admin payment detail page.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `payment_id` — UUID.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "workspace_id": "uuid",
  "invoice_id": "uuid",
  "amount_cents": 4900,
  "currency": "USD",
  "status": "successful",
  "provider": "flutterwave",
  "created_at": "2025-06-01T00:00:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `workspace_id` | UUID string \| null | Derived via invoice — null if unresolvable. |
| `invoice_id` | UUID string \| null | null if payment has no linked invoice. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Payment found. |
| `404` | Payment does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /payments/{payment_id}/refund

Issue a manual refund for a payment via the payment provider.

### Frontend intent

Used to process refunds as part of support actions or billing corrections.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `reason` | string | Yes | Min 10 chars | Reason for refund |

```json
{
  "reason": "Customer reported duplicate charge — confirmed and approved for refund"
}
```

### Response

Status: `200`

```json
{
  "refunded": true,
  "payment_id": "uuid",
  "amount_cents": 4900,
  "reason": "Customer reported duplicate charge — confirmed and approved for refund",
  "provider_refund_id": "flw_refund_abc123",
  "provider_refund_status": "completed"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `provider_refund_status` | string | Status returned by the provider. May not be `completed` immediately — depends on the provider. |

### Backend behavior

- Returns `400` if the payment is already refunded.
- Returns `400` if the payment status is not `succeeded`, `paid`, or `successful`.
- Returns `400` if the payment has no `provider_transaction_id`.
- Calls the Flutterwave refund API. If the call fails, returns `400` with a support contact message — the payment status is not changed.
- On success: sets payment `status = "refunded"`, records `refunded_by`, `refund_reason`, `refunded_at`, and `provider_refund_id` in the payment meta.
- Written to the audit log as `admin.payment_refunded`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Refund issued. |
| `400` | Already refunded, invalid payment status, no transaction ID, or provider call failed. |
| `404` | Payment does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /audit

Query the platform-wide audit log.

### Frontend intent

Used on the admin audit log page to inspect who did what and when.

### Authentication

Bearer token — superadmin only.

### Request

Query parameters:

| Parameter | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `filter_user_id` | UUID | No | — | Filter to entries by this user |
| `action` | string | No | Max 100 chars | Exact match when no `%`/`_` wildcards, else `ILIKE` with `gin_trgm` index (`ix_audit_logs_action_trgm`); `%`/`_`/`\` are escaped with `escape '\'`. Use plain `admin.user_` for exact, or `%user%` for substring. |
| `limit` | integer | No | Max 500, default 100 | — |
| `offset` | integer | No | Min 0, default 0 | — |
| `exclude_temporary_users` | boolean | No | Default false | Exclude entries from temporary users |
| `only_temporary_users` | boolean | No | Default false | Only show entries from temporary users |

`exclude_temporary_users` and `only_temporary_users` cannot both be `true` — returns `400`. Backend uses `ILIKE` only when the `action` string contains `%`/`_`; otherwise exact `=` — avoids seq scan via `ix_audit_logs_action_trgm` (`pg_trgm` GIN).

### Response

Status: `200`

```json
{
  "logs": [
    {
      "id": "uuid",
      "actor_id": "uuid",
      "workspace_id": "uuid",
      "action": "admin.user_banned",
      "resource_type": "user",
      "resource_id": "uuid",
      "diff": {},
      "meta": {},
      "ip_address": "1.2.3.4",
      "created_at": "2025-06-30T10:00:00Z"
    }
  ]
}
```

`logs` is the same discriminated union on `action` as `GET /api/v1/audit` (see `audit.md` for every action's `diff` and `meta`). It differs in one way: here `ip_address` is filled in.

| Field | Type | Notes |
| --- | --- | --- |
| `actor_id` | UUID \| null | null for system-generated entries. Was `user_id`. |
| `workspace_id` | UUID \| null | null if action is not workspace-scoped. |
| `diff`, `meta` | object | Closed, per action. `meta` is new here: this endpoint used to omit it. |
| `ip_address` | string \| null | null if not captured. |
| `action` | string | An action from the list, or `legacy_unclassified` with `recorded_action` for a row the contract does not classify. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `400` | Both `exclude_temporary_users` and `only_temporary_users` are true. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /stats

Get platform-wide usage statistics.

### Frontend intent

Used on the admin dashboard to display a high-level health overview.

### Authentication

Bearer token — superadmin only.

### Request

No parameters.

### Response

Status: `200`

```json
{
  "users": {
    "total": 1402,
    "new_last_30_days": 87
  },
  "workspaces": {
    "total": 983,
    "by_tier": {
      "explorer": 800,
      "team": 400,
      "business": 150,
      "enterprise": 52
    }
  },
  "connections": 2140,
  "backups": 5023,
  "migrations_applied": 8701
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `users.total` | integer | Count of active users only. |
| `workspaces.total` | integer | Count of active workspaces only. |
| `workspaces.by_tier` | object | Active workspaces grouped by `billing_tier`. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /diagnostics

Run all diagnostic checks and return a summary.

### Frontend intent

Used on the admin diagnostics page to get a full health overview of the platform's infrastructure dependencies.

### Authentication

Bearer token — superadmin only.

### Request

No parameters. A cooldown of 30 seconds is enforced **per admin** (`admin:diag:{user_id}:last_run` in Redis, not a global key) — the same admin calling twice within 30s gets `429`; a different admin is not blocked.

### Response

Status: `200`

```json
{
  "overall_status": "success",
  "generated_at": "2025-06-30T14:00:00Z",
  "checks": [
    {
      "check_id": "database_connectivity",
      "status": "success",
      "message": "Application database connectivity is healthy.",
      "duration_ms": 12,
      "details": {
        "probe": "SELECT 1",
        "result": 1
      }
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `overall_status` | enum string | One of: `success`, `warning`, `info`, `error`. Derived from worst check status. |
| `checks[].status` | enum string | One of: `success`, `warning`, `info`, `error`. |
| `checks[].duration_ms` | integer | Wall time of the check in milliseconds. |
| `checks[].details` | object | Check-specific detail. Structure varies by check. |

Available check IDs: `database_connectivity`, `redis_connectivity`, `pg_dump_runtime`.

### Backend behavior

- Enforces a 30-second global cooldown using a Redis atomic lock. Returns `429` if the cooldown is active.
- A notification is dispatched to the calling admin after all checks complete.
- Written to the audit log as `admin.diagnostics.overview`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | All checks ran (individual checks may report `error` or `warning`). |
| `429` | Cooldown active — retry after 30 seconds. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /diagnostics/{check_id}

Run a single diagnostic check by ID.

### Frontend intent

Used to re-run one specific check without triggering a full overview.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `check_id` — one of `database_connectivity`, `redis_connectivity`, `pg_dump_runtime`.

Subject to the same 30-second global cooldown as the overview endpoint.

### Response

Status: `200`

```json
{
  "check_id": "redis_connectivity",
  "status": "success",
  "message": "Redis connectivity is healthy.",
  "duration_ms": 3,
  "details": {
    "ping": "True"
  }
}
```

### Backend behavior

- Shares the 30-second cooldown with `GET /admin/diagnostics`.
- A notification is dispatched to the calling admin after the check completes.
- Written to the audit log as `admin.diagnostics.single`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Check ran. |
| `404` | `check_id` is not a recognised check. |
| `429` | Cooldown active. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /flags

Set a user-level feature flag override.

### Frontend intent

Used to enable or disable a specific feature for a single user without changing the system-wide flag.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `flag_name` | string | Yes | Min 1 char, alphanumeric + `.`, `-`, `_` only | Flag identifier |
| `user_id` | UUID string | Yes | — | Target user |
| `enabled` | boolean | Yes | — | Enable or disable |
| `ttl_days` | integer | No | 1–365, default 30 | How long the override persists |

```json
{
  "flag_name": "new_query_editor",
  "user_id": "uuid",
  "enabled": true,
  "ttl_days": 14
}
```

### Response

Status: `200`

```json
{
  "set": true,
  "flag": "new_query_editor",
  "user_id": "uuid",
  "enabled": true
}
```

### Backend behavior

- Stored in Redis with a TTL of `ttl_days * 86400` seconds.
- Written to the audit log as `admin.flag.set`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Flag set. |
| `422` | `flag_name` contains invalid characters or `ttl_days` is out of range. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## DELETE /flags/{flag_name}/{target_user_id}

Remove a user-level feature flag override.

### Frontend intent

Used to restore a user to the system-wide flag default.

### Authentication

Bearer token — superadmin only.

### Request

Path parameters: `flag_name` (alphanumeric + `.`, `-`, `_`), `target_user_id` (UUID).

### Response

Status: `200`

```json
{
  "removed": true
}
```

`removed: false` is returned if no override existed — the operation is still `200`.

### Backend behavior

- Returns `400` if `flag_name` contains invalid characters.
- Written to the audit log as `admin.flag.removed`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Override removed (or did not exist). |
| `400` | `flag_name` contains invalid characters. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /system-flags/{flag_name}

Get the current value of a system-wide feature flag.

### Frontend intent

Used to inspect the platform-level state of a feature gate.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `flag_name` — alphanumeric + `.`, `-`, `_`.

### Response

Status: `200`

```json
{
  "flag": "new_query_editor",
  "enabled": true,
  "set": true,
  "scope": "system"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `set` | boolean | `false` if the key has never been set in Redis — `enabled` will be `false` in this case. |
| `scope` | string | Always `"system"` for this endpoint. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `400` | `flag_name` contains invalid characters. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /system-flags

Set a system-wide feature flag.

### Frontend intent

Used to enable or disable a feature platform-wide for all users.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `flag_name` | string | Yes | Alphanumeric + `.`, `-`, `_` | Flag identifier |
| `enabled` | boolean | Yes | — | Enable or disable |

```json
{
  "flag_name": "new_query_editor",
  "enabled": true
}
```

### Response

Status: `201`

```json
{
  "flag": "new_query_editor",
  "enabled": true,
  "scope": "system"
}
```

### Backend behavior

- Stored in Redis with no TTL — persists until explicitly changed.
- Written to the audit log as `admin.system_flag_set`.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Flag set. |
| `422` | `flag_name` contains invalid characters. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /system-flags/list

Bulk-retrieve values for multiple system flags.

### Frontend intent

Used on feature flag management pages to load the state of many flags in one call.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `flag_names` | array of strings | Yes | Min 1 item, max 100 items | Flag names to look up |

```json
{
  "flag_names": ["new_query_editor", "ai_suggestions", "beta_tables"]
}
```

### Response

Status: `200`

```json
[
  { "flag": "new_query_editor", "enabled": true },
  { "flag": "ai_suggestions", "enabled": false },
  { "flag": "beta_tables", "enabled": false }
]
```

Flags that have never been set return `enabled: false`. The response order matches the request order.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `422` | A flag name contains invalid characters, or `flag_names` is empty or exceeds 100 items. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /users/{user_id}/rate-limits

Set a rate limit override for a user on a specific endpoint pattern.

### Frontend intent

Used to temporarily raise or lower rate limits for a specific user — e.g. during load testing or to accommodate a high-volume integration.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `endpoint_pattern` | string | Yes | Max 200 chars | Endpoint pattern to override (e.g. `/api/v1/query`) |
| `override_limit` | integer | Yes | Must be > 0 | Max requests |
| `override_window` | integer | Yes | Must be > 0 | Window in seconds |
| `ttl_seconds` | integer | No | Must be > 0, default 86400 | How long the override lasts |

```json
{
  "endpoint_pattern": "/api/v1/query",
  "override_limit": 1000,
  "override_window": 60,
  "ttl_seconds": 3600
}
```

### Response

Status: `201`

```json
{
  "user_id": "uuid",
  "endpoint": "/api/v1/query",
  "limit": 1000,
  "window": 60,
  "ttl_seconds": 3600
}
```

### Backend behavior

- Stored in Redis under `ratelimit:override:{user_id}:{pattern}` with the given TTL.
- Written to the audit log as `admin.rate_limit_override_set`.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Override set. |
| `422` | Validation failure. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## DELETE /users/{user_id}/rate-limits/{endpoint_pattern}

Remove a rate limit override for a user.

### Frontend intent

Used to restore a user to the default platform rate limits.

### Authentication

Bearer token — superadmin only.

### Request

Path parameters: `user_id` (UUID), `endpoint_pattern` (the exact pattern string used when setting the override).

### Response

Status: `200`

```json
{
  "removed": true
}
```

### Backend behavior

- Returns `404` if no override exists for this user + pattern combination.
- Written to the audit log as `admin.rate_limit_override_removed`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Override removed. |
| `404` | Override not found. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /users/bulk/ban

Ban multiple users at once.

### Frontend intent

Used for bulk enforcement actions — e.g. banning accounts associated with an abuse campaign.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `user_ids` | array of UUID strings | Yes | 1–100 items | Users to ban |

```json
{
  "user_ids": ["uuid-1", "uuid-2"]
}
```

### Response

Status: `200`

```json
{
  "banned_count": 2,
  "banned": ["uuid-1", "uuid-2"],
  "errors": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `banned` | array of UUID strings | IDs that were successfully banned. |
| `errors` | array of objects | Per-user errors. Each has `user_id` and `error` string. Never raises — failures are inline. |

### Backend behavior

- Per-user guard: skips the calling admin's own ID, missing users, and superadmins. These appear in `errors`.
- All successful bans are committed in a single transaction.
- A batch audit entry is written for each banned user as `admin.user_banned`.

### Frontend behavior

- The response is always `200` even if all users failed. Check `errors` to surface per-user failures.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Completed — check `errors` for per-user failures. |
| `422` | `user_ids` is empty or exceeds 100 items. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `429` | Rate limited — `10/minute` on `POST /admin/users/bulk/ban`. |

---

## GET /system-settings/{key}

Get a system-wide setting value from Redis.

### Frontend intent

Used to read platform configuration values that affect behaviour across the system.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `key` — alphanumeric + `.`, `-`, `_`, 1–100 characters.

### Response

Status: `200`

```json
{
  "key": "maintenance_mode",
  "value": "true"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `value` | string | Always a string — parse on the frontend if the value is numeric or boolean. |

### Backend behavior

- Returns `404` if the key has never been set.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Setting found. |
| `400` | `key` contains invalid characters or exceeds 100 chars. |
| `404` | Setting has not been set. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /system-settings/{key}

Set a system-wide setting value in Redis.

### Frontend intent

Used to configure platform-wide settings without a deployment.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `key` — alphanumeric + `.`, `-`, `_`, 1–100 characters.

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `value` | string | Yes | Max 10,000 chars | Setting value to store |

```json
{
  "value": "true"
}
```

### Response

Status: `201`

```json
{
  "key": "maintenance_mode",
  "set": true
}
```

### Backend behavior

- Stored in Redis with no TTL — persists indefinitely until overwritten.
- Written to the audit log as `admin.system_setting_changed`. The raw value is not logged — only its length and a 20-character preview.

### Status Codes

| Code | When |
| --- | --- |
| `201` | Setting saved. |
| `400` | `key` contains invalid characters or exceeds 100 chars. |
| `422` | `value` exceeds 10,000 characters. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /extensions/recalculate

Recalculate the extension catalog.

### Frontend intent

Used on the admin extensions page to re-seed and optionally refresh extension metadata from external providers.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `force_refresh_external` | boolean | No | Default false | When true, re-fetches all catalog entries from external providers (capped at 50) |

```json
{
  "force_refresh_external": false
}
```

### Response

Status: `200`

```json
{
  "ok": true,
  "seeded_now": 3,
  "total_entries": 42,
  "refreshed": 0,
  "refresh_capped_at": null,
  "force_refresh_external": false
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `seeded_now` | integer | Number of new entries seeded in this run. |
| `total_entries` | integer | Total entries in the catalog after the operation. |
| `refreshed` | integer | Number of entries refreshed from external providers (0 if `force_refresh_external` is false). |
| `refresh_capped_at` | integer \| null | `50` if the refresh was capped due to catalog size. `null` otherwise. |

### Backend behavior

- Always re-seeds the catalog from internal definitions (idempotent `ON CONFLICT DO NOTHING` — concurrent seeds do not race).
- External refresh is capped at 50 entries per run and now executes **in parallel with `Semaphore(5)` + `gather(return_exceptions=True)`** (previously serial, held DB session up to 250s). Refresh count counts only successful fetches.
- Written to the audit log as `admin.extensions.recalculate`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Completed. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## Changelog

### 2026-12-16 NON-BREAKING

**Changed**
- `_require_superadmin` now mirrors the support router's `_require_staff`: admin routes accept only a superadmin's interactive access-token session, never a superadmin API key and never an impersonation session. A leaked superadmin API key can no longer impersonate users, hard-delete accounts, or grant credits.
- `GET /users/{target_user_id}/api-keys` now surfaces each key's `scope` so a superadmin auditing keys can spot legacy pre-scope keys, which still carry the `admin` ceiling.

### 2026-12-04 NON-BREAKING

**Changed**
- Every error from the admin routes carries a code from one closed set (`AdminErrorCode`), such as `USER_NOT_FOUND`, `WORKSPACE_NOT_FOUND` or `ADMIN_REQUEST_INVALID`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`.

### 2026-11-23 NON-BREAKING

**Fixed**
- `POST` subscription cancel now cancels. It used a member-checked billing call without an acting user and always returned the "could not cancel" error. User hard delete and workspace force delete cancel subscriptions the same way.
- Subscription detail returns `plan_code` (it read a column that does not exist and failed).

### 2026-11-22 NON-BREAKING

**Changed**
- `403` for non-superadmins now carries `SUPERADMIN_REQUIRED`. See [Coded 403s](./teams.md#coded-403s).

### 2026-11-20 NON-BREAKING

**Added**
- Ownership guard, flag and repair: hard-deleting the only owner of an active workspace is refused; workspace detail returns `owner_status`; `GET /admin/workspaces?needs_owner=true` lists workspaces with no active owner; `POST /workspaces/{id}/transfer` restores an ownerless workspace and returns `previous_owner` and `restored`.
- AI credit grant and deduction responses include `workspace` (name and owner).
- `GET /admin/workspaces/{workspace_id}` returns `owner` (`user_id`, `full_name`, `email`, `is_active`), `member_count` and `member_limit`. The read is now audited as `admin.workspace_viewed`.

### 2026-11-19 NON-BREAKING

**Changed**
- Impersonation sessions are read-only. The `impersonated_by` claim was recorded but never enforced, so an impersonation token could delete the account or log the user out everywhere. Any non-read request with such a token now returns `403 IMPERSONATION_READ_ONLY`, and every request made with it is logged.

**Added**
- `PATCH /admin/workspaces/{id}/subdomain` changes a customer's subdomain (support only), with a required reason and an audit entry.

**Fixed**
- `POST /admin/workspaces/{id}/ai-credits/grant` was rejected by the database for every call: it used grant values the table's CHECK constraints do not allow. It now stores a `manual_adjustment` grant, which is counted in the balance and spent.

**Fixed**
- `GET /admin/connections/{id}` always returned `500` (it read a `type` attribute connections do not have). `type` is now the constant `"postgres"`, and `cloud_provider`, `status` and `lifecycle_state` are added.

**Added**
- `GET /admin/workspaces`, `GET /admin/connections` and `GET /admin/migrations`: search, filter and paginate (limit 1 to 100). Superadmin only. Connection and migration lists never include URLs, certificates or SQL bodies.

**Fixed**
- `POST /admin/workspaces/{id}/ai-credits/deduct` always failed with `500` once the workspace existed (it called a missing balance helper and tried to insert a negative grant). It now debits existing grants.

**Changed**
- `POST /admin/workspaces/{id}/transfer` declares its `404`.
- All 43 routes now declare a response schema (`Admin*Response` components), so OpenAPI codegen gets typed clients. Wire shapes are unchanged.
### 2026-09-24 NON-BREAKING (compliance hardening)

**Fixed**
- `GET /admin/system-flags/{name}`, `POST /admin/system-flags/list`, `GET /admin/system-settings/{key}` now correctly decode Redis `bytes→str` (was always `enabled:false` / bytes leak).
- `PATCH /admin/users/{id}/ban` and `POST /admin/users/bulk/ban` now bump `auth_version` — banned tokens are revoked immediately.
- `DELETE /admin/users/{id}` now cancels billing subscriptions for owned workspaces before hard delete (was leaked).
- `DELETE /admin/temp-users/{id}` explicitly deletes `ApiKey`/`Connection` rows; temp password is now Argon2 hash of random token (was plaintext).
- `POST /admin/workspaces/{id}/transfer` resolves live owner via `WorkspaceMember role=owner` (was stale `created_by`).
- `GET /admin/users` count uses filtered `User` query not `subquery()` (perf).
- `GET /admin/audit?action=` now exact-match vs `ILIKE` with `gin_trgm` index `ix_audit_logs_action_trgm`; added `pg_trgm` extension.
- `GET /admin/stats` coerces `null` `billing_tier` → `"unknown"`.
- `DELETE /admin/connections/{id}` and `POST /admin/connections/{id}/unlock` now fail-closed on lock-release failure (was swallowed warning).
- Platform `extension_catalog.category` now `CheckConstraint` `ck_extension_catalog_category` + `pg_trgm` migration `e8f9a0b1c2d3`.

**Changed**
- Diagnostics cooldown is now per-admin `admin:diag:{user_id}:last_run` (was global `admin:diag:last_run` — one admin blocked all).
- Rate limiting: `DELETE /admin/users/{id}`, `DELETE /admin/workspaces/{id}`, `DELETE /admin/connections/{id}`, `POST /admin/users/bulk/ban`, `POST /admin/temp-users`, `POST /admin/migrations/{id}/force-apply` now `10/minute` (`@limiter.limit`).
- Impersonation TTL is `IMPERSONATION_TOKEN_EXPIRE_MINUTES=15` from `core/config.py` (was `min(JWT_ACCESS_TOKEN_EXPIRE_MINUTES,15)`).
- GDPR exports `GET /admin/users/{id}/export` and `GET /admin/workspaces/{id}/export` now include `invoices`/`payments`/`backups`/`notifications` (previously audit-only).
- `POST /admin/extensions/recalculate` external refresh is parallel (`Semaphore(5)`) not serial.
- Catalog `is_stale` now handles naive `last_verified_at`; `increment_install_count` is atomic `UPDATE … +1`; `enrich_extension` validates `^[\w\-]+$` and no longer fabricates `pgxn.org/dist/{slug}/`.

### 2026-07-01 NON-BREAKING

**Added**
- Initial documentation for the Admin domain. Covers all 38 routes across user management, workspace management, billing, connections, migrations, feature flags, rate limits, diagnostics, and system settings.


## Diagnostic check results

`GET /admin/diagnostics` and `GET /admin/diagnostics/{check_id}` return checks as a union on `check_id` (`database_connectivity`, `redis_connectivity`, `pg_dump_runtime`). Each member has its own closed `details` object, and every key in it is `null` when the check did not get that far. `database_connectivity`: `probe`, `result`, `error`. `redis_connectivity`: `ping`, `error`. `pg_dump_runtime`: `path`, `host`, `skipped`, `return_code`, `stderr`, `stream_discarded`, `error`. A check that crashes is reported as `status: "error"` with `details.error` set.
