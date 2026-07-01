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
| `internal_error` | 500 | Unexpected server error. Do not retry automatically. |

---

## GET /admin/users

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
| `tier` | string | No | One of: `explorer`, `builder`, `team`, `mega_team`, `enterprise` | Filter by subscription tier |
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
      "tier": "builder",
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

## GET /admin/users/{target_user_id}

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
  "tier": "builder",
  "is_active": true,
  "is_verified": true,
  "is_superadmin": false,
  "preferences": {},
  "created_at": "2025-01-15T10:30:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Stable user identifier. |
| `preferences` | object | User-level preferences dict. May be empty. |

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

## PATCH /admin/users/{target_user_id}/tier

Override a user's subscription tier.

### Frontend intent

Used in the admin user detail view to manually assign a tier, e.g. during support resolution or account adjustment.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `tier` | string | Yes | One of: `explorer`, `builder`, `team`, `mega_team`, `enterprise` | New tier to assign |

```json
{
  "tier": "team"
}
```

### Response

Status: `200`

```json
{
  "tier": "team"
}
```

### Backend behavior

- Blocked if `target_user_id` equals the calling admin's own ID.
- Blocked if the target user is a superadmin.
- Change is committed to the database and written to the audit log.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Tier updated. |
| `400` | Trying to change own tier, or target is a superadmin. |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |
| `422` | `tier` is not a valid value. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## PATCH /admin/users/{target_user_id}/ban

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
- Sets `is_active` to `false` (ban) or `true` (unban).
- Written to the audit log as `admin.user_banned` or `admin.user_unbanned`.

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

## PATCH /admin/users/{target_user_id}/verify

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

## DELETE /admin/users/{target_user_id}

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
- If `confirm_email` does not match the user's actual email, returns `400`.
- Hard deletes the user row. Cascades to associated data per database FK rules.
- Written to the audit log with `deleted_email`.

### Frontend behavior

- Show a confirmation dialog that requires the user to type the target email before enabling the submit button.
- This action cannot be undone. Make that clear in the UI.

### Status Codes

| Code | When |
| --- | --- |
| `200` | User deleted. |
| `400` | Trying to delete yourself, target is a superadmin, target is a temp user, or email confirmation does not match. |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /admin/users/{target_user_id}/api-keys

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

## DELETE /admin/users/{target_user_id}/api-keys/{key_id}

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

## POST /admin/users/{target_user_id}/impersonate

Generate a short-lived impersonation token to act as another user.

### Frontend intent

Used by support staff to debug user-specific issues by logging in as that user. The returned token is used in place of a normal access token.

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
| `token` | string | JWT access token. Valid for at most 15 minutes. |
| `expires_at` | ISO 8601 UTC string | Hard cap at 15 minutes from issue time regardless of platform `JWT_ACCESS_TOKEN_EXPIRE_MINUTES`. |

### Backend behavior

- Blocked if the target user is a superadmin.
- The token carries `impersonated_by: <admin_user_id>` in its claims.
- TTL is capped at `min(platform_token_expiry, 15 minutes)`.
- Written to the audit log as `admin.user_impersonated`.

### Frontend behavior

- Do not store this token in long-lived storage. Use it for a single session.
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

## GET /admin/users/{user_id}/export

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
    "tier": "builder",
    "created_at": "2025-01-01T00:00:00Z",
    "is_verified": true
  },
  "workspaces": [
    {
      "id": "uuid",
      "name": "My Workspace",
      "role": "owner",
      "tier": "builder"
    }
  ],
  "connections": [
    {
      "id": "uuid",
      "name": "prod-db",
      "type": "postgres",
      "workspace_id": "uuid"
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
| `workspaces` | array | Owned workspaces include `name` and `tier`. Non-owned memberships include `role` only (no `name`/`tier`). |
| `audit_logs_truncated` | boolean | `true` if the user has more than 1000 audit log entries — only the first 1000 are returned. |

### Backend behavior

- Written to the audit log as `admin.user_data_exported`.
- Audit log export is capped at 1000 entries.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Export complete. |
| `404` | User does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /admin/temp-users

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

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. Empty array if none exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /admin/temp-users

Create a temporary user with a fake tier for testing or demo purposes.

### Frontend intent

Used to provision demo accounts for sales calls or QA testing without creating real billing relationships.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `fake_tier` | string | Yes | One of: `explorer`, `builder`, `team`, `mega_team`, `enterprise` | Tier the user will see |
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
- Creates a default workspace for the temp user automatically.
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

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## DELETE /admin/temp-users/{temp_user_id}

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
- Deletes the user and all workspaces they own. Does not cascade to other users' workspaces.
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

## GET /admin/workspaces/{workspace_id}

Get details for any workspace.

### Frontend intent

Used on the admin workspace detail page.

### Authentication

Bearer token — superadmin only.

### Request

Path parameter: `workspace_id` — UUID.

### Response

Status: `200`

```json
{
  "id": "uuid",
  "name": "Acme Corp",
  "is_active": true,
  "tier": "team",
  "created_at": "2025-01-01T00:00:00Z"
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Workspace found. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## DELETE /admin/workspaces/{workspace_id}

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

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## POST /admin/workspaces/{workspace_id}/transfer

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
  "new_owner_email": "newowner@example.com"
}
```

### Backend behavior

- Returns `400` if `new_owner_id` is already the workspace owner.
- Returns `404` if the workspace or the new owner user does not exist.
- Delegates to the teams service `transfer_workspace_ownership` function.
- Written to the audit log as `admin.workspace_ownership_transferred`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Ownership transferred. |
| `400` | `new_owner_id` is already the owner. |
| `404` | Workspace or new owner user not found. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

### Error Codes

Frontend should branch on HTTP status only for this route.

---

## GET /admin/workspaces/{workspace_id}/export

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
      "type": "postgres"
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
| `audit_logs_truncated` | boolean | `true` if the workspace has more than 1000 audit entries — only the first 1000 are included. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Export complete. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /admin/workspaces/{workspace_id}/ai-credits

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
| All credit fields | integer | Values are in credits (not cents). |
| `total_remaining` | integer | Sum of all four buckets. Use this for a single balance display. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Balance returned. |
| `404` | Workspace does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /admin/workspaces/{workspace_id}/ai-credits/grant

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
  "expires_at": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `expires_at` | ISO 8601 UTC string \| null | null if the grant does not expire. |

### Backend behavior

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

## POST /admin/workspaces/{workspace_id}/ai-credits/deduct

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
  "new_balance": 62000
}
```

### Backend behavior

- Returns `400` if the workspace has insufficient credits.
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

## GET /admin/workspaces/{workspace_id}/subscription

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
  "plan_code": "team_monthly",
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

## DELETE /admin/workspaces/{workspace_id}/subscription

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

## GET /admin/connections/{connection_id}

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
  "is_active": true,
  "workspace_id": "uuid",
  "created_by_user_id": "uuid",
  "created_at": "2025-01-01T00:00:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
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

## DELETE /admin/connections/{connection_id}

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

---

## POST /admin/connections/{connection_id}/unlock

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

---

## GET /admin/migrations/{migration_id}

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
  "connection_id": "uuid",
  "name": "add_users_table",
  "status": "applied",
  "applied": true,
  "rolled_back": false,
  "applied_at": "2025-06-01T12:00:00Z",
  "created_at": "2025-05-30T09:00:00Z"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `applied_at` | ISO 8601 UTC string \| null | null if not yet applied. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Migration found. |
| `404` | Migration does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /admin/migrations/{migration_id}/rollback

Roll back an applied migration.

### Frontend intent

Used to undo a migration that was applied incorrectly or caused a problem.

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
- Sets `applied = false`, `rolled_back = true`, and records `rolled_back_at`.
- Written to the audit log as `admin.migration_rollback`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Rolled back. |
| `400` | Migration is not applied, or is already rolled back. |
| `404` | Migration does not exist. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## POST /admin/migrations/{migration_id}/force-apply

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

---

## GET /admin/invoices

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

## GET /admin/invoices/{invoice_id}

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

## GET /admin/payments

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
      "status": "succeeded",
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

## GET /admin/payments/{payment_id}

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
  "status": "succeeded",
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

## POST /admin/payments/{payment_id}/refund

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

## GET /admin/audit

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
| `action` | string | No | Max 100 chars | ILIKE match against action name |
| `limit` | integer | No | Max 500, default 100 | — |
| `offset` | integer | No | Min 0, default 0 | — |
| `exclude_temporary_users` | boolean | No | Default false | Exclude entries from temporary users |
| `only_temporary_users` | boolean | No | Default false | Only show entries from temporary users |

`exclude_temporary_users` and `only_temporary_users` cannot both be `true` — returns `400`.

### Response

Status: `200`

```json
{
  "logs": [
    {
      "id": "uuid",
      "user_id": "uuid",
      "workspace_id": "uuid",
      "action": "admin.user_banned",
      "resource_type": "user",
      "resource_id": "uuid",
      "diff": {},
      "ip_address": "1.2.3.4",
      "created_at": "2025-06-30T10:00:00Z"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `user_id` | UUID string \| null | null for system-generated entries. |
| `workspace_id` | UUID string \| null | null if action is not workspace-scoped. |
| `diff` | object | Action-specific change record. Structure varies by action. |
| `ip_address` | string \| null | null if not captured. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `400` | Both `exclude_temporary_users` and `only_temporary_users` are true. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /admin/stats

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
    "new_last_30_days": 87,
    "by_tier": {
      "explorer": 800,
      "builder": 400,
      "team": 150,
      "mega_team": 42,
      "enterprise": 10
    }
  },
  "workspaces": 983,
  "connections": 2140,
  "backups": 5023,
  "migrations_applied": 8701
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `users.total` | integer | Count of active users only. |
| `users.by_tier` | object | Active users grouped by tier. |
| `workspaces` | integer | Count of active workspaces only. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /admin/diagnostics

Run all diagnostic checks and return a summary.

### Frontend intent

Used on the admin diagnostics page to get a full health overview of the platform's infrastructure dependencies.

### Authentication

Bearer token — superadmin only.

### Request

No parameters. A cooldown of 30 seconds is enforced globally — concurrent or rapid requests return `429`.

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

## GET /admin/diagnostics/{check_id}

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

## POST /admin/flags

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

## DELETE /admin/flags/{flag_name}/{target_user_id}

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

## GET /admin/system-flags/{flag_name}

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

## POST /admin/system-flags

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

## POST /admin/system-flags/list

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

## POST /admin/users/{user_id}/rate-limits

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

## DELETE /admin/users/{user_id}/rate-limits/{endpoint_pattern}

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

## POST /admin/users/bulk/ban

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

---

## POST /admin/users/bulk/tier

Change the tier for multiple users at once.

### Frontend intent

Used to mass-update tiers — e.g. migrating a cohort of users to a new plan.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `user_ids` | array of UUID strings | Yes | 1–100 items | Users to update |
| `tier` | string | Yes | One of: `explorer`, `builder`, `team`, `mega_team`, `enterprise` | Target tier |

```json
{
  "user_ids": ["uuid-1", "uuid-2"],
  "tier": "builder"
}
```

### Response

Status: `200`

```json
{
  "changed_count": 2,
  "changed": [
    { "user_id": "uuid-1", "old_tier": "explorer", "new_tier": "builder" },
    { "user_id": "uuid-2", "old_tier": "explorer", "new_tier": "builder" }
  ],
  "errors": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `changed` | array of objects | Each has `user_id`, `old_tier`, and `new_tier`. |
| `errors` | array of objects | Per-user errors — same structure as bulk ban. |

### Backend behavior

- Skips the calling admin's own ID, missing users, and superadmins — these appear in `errors`.
- All successful changes are committed in a single transaction.
- Batch audit entries written as `admin.tier_override`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Completed — check `errors` for per-user failures. |
| `422` | Validation failure. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## GET /admin/system-settings/{key}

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

## POST /admin/system-settings/{key}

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

## POST /admin/extensions/recalculate

Recalculate the extension catalogue.

### Frontend intent

Used on the admin extensions page to re-seed and optionally refresh extension metadata from external providers.

### Authentication

Bearer token — superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `force_refresh_external` | boolean | No | Default false | When true, re-fetches all catalogue entries from external providers (capped at 50) |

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
| `total_entries` | integer | Total entries in the catalogue after the operation. |
| `refreshed` | integer | Number of entries refreshed from external providers (0 if `force_refresh_external` is false). |
| `refresh_capped_at` | integer \| null | `50` if the refresh was capped due to catalogue size. `null` otherwise. |

### Backend behavior

- Always re-seeds the catalogue from internal definitions.
- External refresh is capped at 50 entries per run.
- Written to the audit log as `admin.extensions.recalculate`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Completed. |
| `401` | Missing or invalid token. |
| `403` | Caller is not a superadmin. |

---

## Changelog

### 2026-07-01 NON-BREAKING

**Added**
- Initial documentation for the Admin domain. Covers all 38 routes across user management, workspace management, billing, connections, migrations, feature flags, rate limits, diagnostics, and system settings.
