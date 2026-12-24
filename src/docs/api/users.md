# Users Documentation

## Overview

The Users domain exposes authenticated account-profile operations after identity has been established by Auth. The frontend uses it to read the current account profile, update display name, choose or upload a platform-owned avatar, manage preferences, and manage API keys. Avatar display is backend-owned: the frontend never submits arbitrary avatar URLs, and profile responses expose exactly one active avatar URL resolved by the backend.

### Base URL

```
/api/v1/users
```

### Authentication

All routes require `Authorization: Bearer <credential>`. Most Users routes accept a JWT access token or a valid Calyphant API key through the shared auth dependency. Share-link guest sessions are rejected for account operations. `DELETE /me` is stricter and requires an interactive JWT access token.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (JSON mutations) | `application/json`; avatar uploads use `multipart/form-data` |

### Error Codes

Users routes do not currently expose a stable application error-code enum. Error responses use FastAPI's `detail` field, either as a string for route/auth errors or as a validation error array for request validation failures. Each route section lists the concrete `detail` shapes the frontend may branch on.

---

#### GET /me

Return the authenticated account user's profile. This route is the frontend's source of truth for the current account profile only; it does not return workspace membership, preferences, API keys, authorization roles, or internal security state.

### Frontend intent

Fetch the current authenticated account profile upon session initiation to hydrate the active user state in the UI.

### Authentication

Bearer token required (interactive JWT access token or Calyphant API key). Share-link guest sessions are rejected.

### Backend behavior

- Requires `Authorization: Bearer <access_token>` or a valid Calyphant API key accepted by the shared auth dependency.
- Does not accept a request body, query parameters, or path parameters.
- Rejects share-link guest sessions because share-link guests are synthetic workspace viewers, not account users.
- Reads the active user row for the authenticated principal and returns a bounded public profile.
- Does not mutate user state, workspace state, preferences, API keys, auth versions, or telemetry-visible profile data. (API-key-authenticated calls still trigger a best-effort `last_used_at` telemetry write on the credential row inside the auth dependency — see `GET /me/api-keys`.)

### Request

No request body.

### Response

Status: `200 OK`

```json
{
  "id": "7c0d4c7e-8d85-4c6a-9f5e-53f9e97f5f4f",
  "email": "user@example.com",
  "full_name": "Ada Lovelace",
  "avatar_url": "https://assets.calyphant.com/avatars/users/7c0d4c7e/avatar.webp",
  "avatar": {
    "source": "custom",
    "url": "https://assets.calyphant.com/avatars/users/7c0d4c7e/avatar.webp",
    "platform_avatar_slug": null
  },
  "is_verified": true,
  "is_superadmin": false,
  "onboarded": true,
  "onboarded_at": "2026-01-16T10:30:00+00:00",
  "onboarding_started_at": "2026-01-15T10:30:00+00:00",
  "onboarding_completed_at": "2026-01-16T10:30:00+00:00",
  "workspace_slots_total": 1,
  "created_at": "2026-01-15T10:30:00+00:00"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Stable user account identifier. |
| `email` | string | Current account email address. |
| `full_name` | string | User-controlled display name. Always present; never `null`. |
| `avatar_url` | string \| null | Backend-resolved active display avatar URL. This is output-only; the frontend never submits it. **Deprecated alias of `avatar.url`** — kept for legacy clients. New clients must read `avatar.url` first and fall back to `avatar_url` only when `avatar` is `null`. Both fields always carry the same URL when `avatar` is present (`domains/users/service.py:997-1006`). |
| `avatar` | object \| null | Backend-resolved active avatar. If `source` is `custom`, platform fallback details are not included. If `source` is `platform`, `platform_avatar_slug` identifies the selected platform avatar. **Priority: `avatar.url` > `avatar_url`**. |
| `is_verified` | boolean | Whether the account email/security state is verified. Normal JWT access already requires a verified active account. |
| `is_superadmin` | boolean | Whether the account is platform staff. A display hint for showing staff navigation; every `/admin` route enforces it on the server. Always `false` on an impersonation token's account. |
| `onboarded` | boolean | Whether the account has completed onboarding. |
| `onboarded_at` | ISO 8601 datetime string \| null | When onboarding completed. `null` when not onboarded. |
| `onboarding_started_at` | ISO 8601 datetime string \| null | When onboarding started. |
| `onboarding_completed_at` | ISO 8601 datetime string \| null | When onboarding completed. |
| `workspace_slots_total` | integer | Total workspace slots (entitlement). |
| `created_at` | ISO 8601 datetime string | Account creation timestamp. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | The bearer credential is valid, represents a real account user, and the active user row is found. |
| `401` | The authorization header is missing, invalid, expired, revoked, tied to an inactive/deleted/unverified account, tied to an inactive workspace, or uses the wrong token type. |
| `403` | The credential is valid but represents a share-link guest session, or an API-key-authenticated account whose API access is suspended because the account is not verified. |
| `404` | The credential authenticated, but the active user row no longer exists by the time the route reads it. This is a defensive race-condition response, not a normal frontend state. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

### Error Response Shapes

Users routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `401` | `"Authorization header missing."` | No bearer credential was provided. |
| `401` | `"Token has expired."` | The JWT `exp` has passed. |
| `401` | `"Invalid token."` | The JWT cannot be decoded or verified. |
| `401` | `"Invalid token type. Use an access token."` | A non-access JWT, such as a refresh token, is sent to this route. |
| `401` | `"User is no longer active."` | JWT state validation finds an inactive, deleted, unverified, or missing account. |
| `401` | `"User, workspace, or membership is no longer active."` | JWT state validation cannot find the claimed active workspace membership. |
| `401` | `"Token has been revoked."` | The JWT `user_auth_version` no longer matches the user row. |
| `401` | `"Workspace is no longer active."` | The JWT workspace claim points to an inactive workspace. |
| `401` | `"Workspace token has been revoked."` | The JWT `workspace_auth_version` no longer matches the workspace row. |
| `401` | `"Invalid or expired share guest session."` | An opaque bearer token is treated as a share-link session but is invalid or expired. |
| `401` | `"Invalid or expired API key."` | A `caly_` API key is missing, inactive, expired, or no longer tied to an active workspace membership/user. |
| `403` | `"Account is not verified. API access is suspended."` | API-key authentication succeeds for an unverified account. |
| `403` | `"Share-link guests cannot perform account operations."` | A valid share-link guest session tries to read the account profile. |
| `404` | `"User not found."` | The credential authenticated, but no active user row is found during route execution. |
| `503` | `"Database not ready."` | JWT, share-link or API-key auth cannot start because the database session factory is unavailable. |

### Frontend behavior

- Use this route to hydrate the current account profile after login, refresh, or app boot.
- Display `avatar?.url ?? avatar_url`. `avatar_url` is a deprecated alias kept for legacy clients; `avatar` is the source of truth (`avatar.source` is `custom` or `platform`). `PATCH /me` `domains/users/service.py:829` never accepts `avatar_url` — display URLs are backend-owned.
- Treat `full_name` as an always-present display field and `avatar_url` as a nullable legacy alias.
- Do not infer workspace role, workspace membership, notification preferences, API keys, or account deletion state from this response.
- On `401`, clear the current auth session and send the user through login or token refresh flow as appropriate.
- On `403` with `"Share-link guests cannot perform account operations."`, keep the user in the share-link viewer experience instead of account settings.
- On `404`, treat the session as unusable and force re-authentication.

### Domain behavior

`GET /me` answers one domain question: "Which real account user is currently authenticated?" The route is intentionally read-only and account-scoped. It preserves the boundary between account identity and workspace authorization by returning profile fields only, not workspace roles or permissions. A share-link guest can be authenticated for workspace viewing, but cannot have an account profile because no real `users` row exists for that synthetic principal.

---

#### DELETE /me

Soft-delete the authenticated account user. This is a destructive account operation and must be called with an interactive access token; Calyphant API keys and share-link guest sessions are not allowed to delete accounts.

### Frontend intent

Trigger account deletion from account settings after requiring double confirmation from the user.

### Authentication

Bearer token required. Must be an interactive JWT access token (API keys and share guest sessions rejected).

### Backend behavior

- Requires `Authorization: Bearer <access_token>` from an interactive account session.
- Does not accept API-key authentication, even when the API key belongs to the same account.
- Does not accept share-link guest sessions.
- Does not accept a request body, query parameters, or path parameters.
- Blocks deletion with `409` when the authenticated user is the sole active owner of one or more active workspaces (no other `owner`-role member exists on that workspace). No account state is mutated when this check fails; the caller must transfer ownership to another member, or delete the workspace, first. This mirrors the sole-owner block on `DELETE /workspaces/{workspace_id}/leave` in the Teams domain.
- Marks the user inactive, sets `deleted_at`, anonymizes the account email, replaces `full_name` with `"Deleted User"`, clears `avatar_url`, clears custom avatar display fields, and increments `auth_version` so previously issued user tokens stop validating.
- If the user has a persisted custom avatar R2 key, commits account deletion before deleting that object from storage; the persisted key is cleared only after storage deletion succeeds.
- Returns `204 No Content` on successful deletion.
- Returns `503 Service Unavailable` and restores the account row if custom avatar storage cleanup fails; the persisted R2 key remains available for retry or manual cleanup.
- May also return `204 No Content` if the authenticated account becomes inactive before the deletion helper finds it; the operation is treated as idempotent from the caller's perspective.

### Request

No request body.

### Response

Status: `204 No Content`

No response body.

```txt
(empty body)
```

### Status Codes

| Code | When |
| --- | --- |
| `204` | The interactive access token is valid and the delete operation completes. |
| `401` | The authorization header is missing, invalid, expired, revoked, tied to an inactive/deleted/unverified account, tied to an inactive workspace, or uses the wrong token type. |
| `403` | The credential is valid but is an API key, a share-link guest session, or an API-key-authenticated account whose API access is suspended because the account is not verified. |
| `409` | The authenticated user is the sole active owner of one or more active workspaces. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready, or the user's custom avatar object cannot be deleted from storage. |

### Error Response Shapes

Users routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `401` | `"Authorization header missing."` | No bearer credential was provided. |
| `401` | `"Token has expired."` | The JWT `exp` has passed. |
| `401` | `"Invalid token."` | The JWT cannot be decoded or verified. |
| `401` | `"Invalid token type. Use an access token."` | A non-access JWT, such as a refresh token, is sent to this route. |
| `401` | `"User is no longer active."` | JWT state validation finds an inactive, deleted, unverified, or missing account. |
| `401` | `"User, workspace, or membership is no longer active."` | JWT state validation cannot find the claimed active workspace membership. |
| `401` | `"Token has been revoked."` | The JWT `user_auth_version` no longer matches the user row. |
| `401` | `"Workspace is no longer active."` | The JWT workspace claim points to an inactive workspace. |
| `401` | `"Workspace token has been revoked."` | The JWT `workspace_auth_version` no longer matches the workspace row. |
| `401` | `"Invalid or expired share guest session."` | An opaque bearer token is treated as a share-link session but is invalid or expired. |
| `401` | `"Invalid or expired API key."` | A `caly_` API key is missing, inactive, expired, or no longer tied to an active workspace membership/user. |
| `403` | `"Interactive access token required for account deletion."` | An API key or other non-interactive credential attempts account deletion. |
| `403` | `"Account is not verified. API access is suspended."` | API-key authentication succeeds for an unverified account before the route rejects API-key account deletion. |
| `403` | `"Share-link guests cannot perform account operations."` | A valid share-link guest session tries to delete an account. |
| `409` | `"You are the only owner of one or more workspaces. Transfer ownership to another member or delete the workspace before deleting your account."` | The user is the sole active owner of at least one active workspace. |
| `503` | `"Database not ready."` | JWT, share-link or API-key auth cannot start because the database session factory is unavailable. |
| `503` | `"Custom avatar cleanup failed; account deletion was not completed."` | The account has a custom avatar R2 key, but backend storage cleanup failed. The account deletion is aborted and the persisted key is not cleared. |

### Frontend behavior

- Use this route only from an authenticated account-settings deletion flow after explicit user confirmation.
- Send an interactive access token, not a Calyphant API key.
- Send no request body; the authenticated principal is the account being deleted.
- On `204`, clear local auth state, discard cached profile/workspace data, stop using existing tokens, and move the user out of the signed-in app shell.
- On `403` with `"Interactive access token required for account deletion."`, retry only after obtaining an interactive access token; do not retry with an API key.
- On `409` with the sole-owner detail, keep the user in the account-deletion flow and route them to workspace ownership transfer (Teams domain `POST /workspaces/{workspace_id}/transfer-ownership`) or workspace deletion (`DELETE /workspaces/{workspace_id}`) before allowing retry; do not clear local auth state because the account remains active.
- On `503` with `"Custom avatar cleanup failed; account deletion was not completed."`, keep the user in the account-deletion flow and allow retry after backend storage recovers; do not clear local auth state because the account remains active.

### Domain behavior

`DELETE /me` means the account owner intentionally removes their own account from active use. The backend keeps the user row for referential integrity and audit continuity, but the account can no longer authenticate after deletion because it is inactive and its auth version changes. Custom avatar storage cleanup is part of the account-deletion transaction boundary from the frontend's perspective: the backend does not delete the stored object until the account-deletion row update commits, and if cleanup cannot be confirmed, account deletion does not complete and the persisted storage key is retained. Machine credentials are deliberately less powerful than an interactive account session: an API key can automate workspace/API workflows, but it cannot express the user's interactive intent to delete the account. Account deletion cannot silently orphan a workspace: the same sole-owner invariant that blocks `DELETE /workspaces/{workspace_id}/leave` in the Teams domain is enforced here too, so a workspace can never end up with zero active owners as a side effect of its owner deleting their account.

---

#### PATCH /me

Update the authenticated account user's editable profile metadata: display name and selected platform avatar fallback. This route never accepts arbitrary avatar URLs and never handles binary avatar uploads.

### Frontend intent

Save edits to user profile (e.g. updating display name or choosing an illustrated platform avatar).

### Authentication

Bearer token required (JWT access token or Calyphant API key). Share-link guests rejected.

### Backend behavior

- Requires `Authorization: Bearer <access_token>` or a valid Calyphant API key accepted by the shared auth dependency.
- Rejects share-link guest sessions.
- Accepts only `full_name` and `platform_avatar_slug`. Unknown fields are rejected.
- Rejects `{}` because an empty patch has no profile command.
- Rejects `null` for both supported fields. To remove or replace custom uploaded avatars, use the avatar-specific routes.
- `platform_avatar_slug` changes the always-present platform fallback. If a custom uploaded avatar is active, the response still returns the custom avatar only.
- Mutates `updated_at` only after a valid profile field is accepted.

### Request

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `full_name` | string | No | 1-120 chars; cannot be `null` | Sets the user-facing display name. Omit to leave unchanged. |
| `platform_avatar_slug` | string | No | 1-80 chars; lowercase letters, digits, hyphen; cannot be `null`; must reference an active platform avatar | Sets the platform avatar fallback. Omit to leave unchanged. |

At least one supported field must be present. Do not send `avatar_url`; it is backend-owned output.

```json
{
  "full_name": "Ada Lovelace",
  "platform_avatar_slug": "owl-indigo"
}
```

### Response

Status: `200 OK`

Returns the same profile shape as `GET /me`. The `avatar` object and `avatar_url` always carry the same URL when `avatar` is present — `avatar_url` is the deprecated alias. If a custom avatar is active, platform avatar details are filtered out of the response.

```json
{
  "id": "7c0d4c7e-8d85-4c6a-9f5e-53f9e97f5f4f",
  "email": "user@example.com",
  "full_name": "Ada Lovelace",
  "avatar_url": "https://assets.calyphant.com/avatars/platform/owl-indigo.webp",
  "avatar": {
    "source": "platform",
    "url": "https://assets.calyphant.com/avatars/platform/owl-indigo.webp",
    "platform_avatar_slug": "owl-indigo"
  },
  "is_verified": true,
  "is_superadmin": false,
  "onboarded": true,
  "onboarded_at": "2026-01-16T10:30:00+00:00",
  "onboarding_started_at": "2026-01-15T10:30:00+00:00",
  "onboarding_completed_at": "2026-01-16T10:30:00+00:00",
  "workspace_slots_total": 1,
  "created_at": "2026-01-15T10:30:00+00:00"
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | The profile patch is valid and the active user row is updated. |
| `401` | The authorization header is missing, invalid, expired, revoked, tied to an inactive/deleted/unverified account, tied to an inactive workspace, or uses the wrong token type. |
| `403` | The credential is valid but represents a share-link guest session, or an API-key-authenticated account whose API access is suspended because the account is not verified. |
| `404` | The credential authenticated, but the active user row no longer exists by the time the route reads it. |
| `422` | The body is empty, contains unknown fields such as `avatar_url`, contains `null`, violates field bounds, or references an unavailable platform avatar. Details: `"At least one profile field must be provided."`, `"<field> cannot be null."`, `"Platform avatar is not available."` (plus FastAPI validation arrays for unknown-field/bound violations). |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

### Frontend behavior

- Send only fields the user intentionally changed.
- Do not send `avatar_url`; display URLs are produced by the backend.
- Do not send `null`; omit unchanged fields instead.
- Use `GET /avatar-options` to populate `platform_avatar_slug` choices.
- If a custom avatar is active, changing `platform_avatar_slug` only changes the fallback used after custom avatar deletion.

### Domain behavior

`PATCH /me` applies explicit account-profile metadata changes. The route owns display-name mutation and platform-avatar fallback selection only. Uploaded avatar lifecycle is separate because image files require binary validation, resizing, storage ownership, and cleanup that do not belong in JSON profile patch semantics.

---

#### GET /me/onboarding

Report which onboarding steps are done. Nothing is stored for this: every field is derived from the account and its workspaces at request time.

### Frontend intent

Drive the first-run screen. Show the name field (with the avatar picker beside it) while `next_step` is `name`, then the "connect a database" step while it is `connection`. When `complete` is `true`, show the Done button.

### Authentication

Accepts a JWT access token or a valid Calyphant API key; share-link guest sessions are rejected.

### Backend behavior

- `name` is done when `full_name` is not blank, not `Deleted User`, and not the signup placeholder `User` followed by 12 hex characters. Signup uses that placeholder when no name was supplied.
- `connection` is done when the user belongs to at least one active workspace (any role) that has at least one active connection. The user's personal workspace is created at signup, so it is not a step.
- The avatar is not a step. Signup already assigns every user one platform avatar, chosen pseudo-randomly from the user id. Use `GET /avatar-options` and `PATCH /me` with `platform_avatar_slug` to change it.
- `next_step` is the first step that is not done, in the order `name`, `connection`, or `null` when none is left.
- `completed_at` is when the Done button was accepted, `null` until then. It is independent of `complete`: a user can be `complete` before pressing Done.

### Request

No query parameters or request body.

### Response

Status: `200`

```json
{
  "steps": [
    { "key": "name", "done": true },
    { "key": "connection", "done": false }
  ],
  "complete": false,
  "next_step": "connection",
  "completed_at": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `steps` | array | Always `name` then `connection`. |
| `steps[].key` | `"name"` or `"connection"` | Step identifier. |
| `steps[].done` | boolean | Whether the step's condition holds right now. |
| `complete` | boolean | `true` when every step is done. |
| `next_step` | `"name"`, `"connection"` or `null` | First step not done. |
| `completed_at` | ISO 8601 string or `null` | Set by `POST /me/onboarding/complete`. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | State returned. |
| `401` | Authorization header is missing, expired, invalid, revoked or inactive. |
| `403` | Caller is a share-link guest. |
| `404` | The account no longer exists. |

---

#### POST /me/onboarding/complete

The Done button. Records that the user finished onboarding.

### Frontend intent

Call it when the user presses Done on the last step. If it returns `409`, send the user to the step in `detail.next_step`. Repeating the call is safe.

### Authentication

Accepts a JWT access token or a valid Calyphant API key; share-link guest sessions are rejected.

### Backend behavior

- Re-derives the steps and refuses with `409` unless every one is done, so a client cannot mark a step done that is not.
- On the first accepted call sets `onboarded` to `true` and stamps `onboarded_at` and `onboarding_completed_at` with the same time. `onboarding_started_at` is left as it is.
- Later calls change nothing and return the original `completed_at`.
- Does not create anything and sends no email.

### Request

No path parameters, query parameters or request body.

### Response

Status: `200`, same shape as `GET /me/onboarding` with `complete: true` and `completed_at` set.

```json
{
  "steps": [
    { "key": "name", "done": true },
    { "key": "connection", "done": true }
  ],
  "complete": true,
  "next_step": null,
  "completed_at": "2026-11-19T22:10:00+00:00"
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Onboarding is recorded, or was already. |
| `401` | Authorization header is missing, expired, invalid, revoked or inactive. |
| `403` | Caller is a share-link guest. |
| `404` | The account no longer exists. |
| `409` | A step is not done. `detail` is `{"code": "ONBOARDING_INCOMPLETE", "next_step": "name" or "connection"}`. |

---

#### GET /avatar-options

List active platform-owned illustration avatars the user can choose as their fallback or active avatar.

### Frontend intent

Retrieve the catalog of predefined platform illustration avatars to display in the profile avatar picker modal.

### Authentication

Accepts a JWT access token or a valid Calyphant API key; share-link guest sessions are rejected.

### Request

No query parameters or request body.

### Backend behavior

- Reads active rows from the platform avatar catalog database table (not a static list).
- Maps each active avatar to its slug, UI display name, and backend-owned public preview URL.
- An empty catalog returns `{"avatars": []}` with status `200`.

### Frontend behavior

- Render avatar options in avatar picker dialog/dropdown.
- When an avatar option is selected, call `PATCH /me` with `{"platform_avatar_slug": slug}`.

### Response

Status: `200 OK`

```json
{
  "avatars": [
    {
      "slug": "owl-indigo",
      "display_name": "Indigo Owl",
      "avatar_url": "https://assets.calyphant.com/avatars/platform/owl-indigo.webp"
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `avatars[].slug` | string | Stable ID to send as `platform_avatar_slug` in `PATCH /me`. |
| `avatars[].display_name` | string | UI label for the avatar choice. |
| `avatars[].avatar_url` | string | Backend-owned display URL for previewing the platform avatar. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Active platform avatar options are returned. |
| `401` | The authorization header is missing or invalid. |
| `403` | A share-link guest session tries to list account avatar options. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

---

#### POST /me/avatar

Upload a custom profile avatar. The backend validates, decodes, resizes, re-encodes, stores the processed image in Cloudflare R2, and returns the resulting active profile avatar.

### Frontend intent

Upload a custom image file (JPEG, PNG, WebP) from the user's local disk to set as their profile avatar.

### Authentication

Bearer token required. Account user required (share-link guest sessions rejected).

### Request

Body: `multipart/form-data`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `file` | file | Yes | JPEG, PNG, or WebP; max 5MB before processing; must decode as a valid image | SVG and arbitrary URLs are not accepted. The backend strips metadata by re-encoding. |

### Backend behavior

- Validates and reads the uploaded multipart file (max 5MB).
- Decodes the image, resizes it, strips EXIF metadata, and re-encodes to WebP in a background thread.
- Stores the processed WebP image in Cloudflare R2 object storage under key `avatars/users/{user_id}/avatar.webp`.
- In a database transaction, updates the user row: sets `custom_avatar_r2_key`, `custom_avatar_url`, and `custom_avatar_active = True`.
- Deletes any previous custom avatar object from R2 after the database transaction commits.
- Returns the updated `UserResponse`.

### Frontend behavior

- Send only the `file` form field. The file may be up to 5MB; the backend allows normal multipart envelope overhead for this route. Extra form fields are ignored (only the total-body ingress cap applies), not rejected.
- Update the avatar display throughout the application shell immediately upon receiving the response.

### Response

Status: `200 OK`

Returns the same profile shape as `GET /me` with `avatar.source = "custom"`. Platform fallback details are not included while the custom avatar is active.

```json
{
  "id": "7c0d4c7e-8d85-4c6a-9f5e-53f9e97f5f4f",
  "email": "user@example.com",
  "full_name": "Ada Lovelace",
  "avatar_url": "https://assets.calyphant.com/avatars/users/7c0d4c7e/avatar.webp",
  "avatar": {
    "source": "custom",
    "url": "https://assets.calyphant.com/avatars/users/7c0d4c7e/avatar.webp",
    "platform_avatar_slug": null
  },
  "is_verified": true,
  "is_superadmin": false,
  "onboarded": true,
  "onboarded_at": "2026-01-16T10:30:00+00:00",
  "onboarding_started_at": "2026-01-15T10:30:00+00:00",
  "onboarding_completed_at": "2026-01-16T10:30:00+00:00",
  "workspace_slots_total": 1,
  "created_at": "2026-01-15T10:30:00+00:00"
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | The image is valid, processed, stored, any previous custom avatar object is deleted, and the new avatar is activated. |
| `401` | The authorization header is missing or invalid. |
| `403` | A share-link guest session tries to upload an account avatar. |
| `404` | The authenticated active user row cannot be found. |
| `413` | The file exceeds 5MB, image dimensions are too large, or the whole multipart body exceeds the 5MB + envelope-overhead ingress cap (detail `"Payload Too Large. Ingress connection severed."` — severed at the middleware layer before the handler runs). |
| `415` | The upload content type is not JPEG, PNG, or WebP. |
| `422` | The file is empty, corrupted, or cannot be decoded as a supported image. |
| `503` | Avatar image processing, avatar storage upload, previous-avatar storage cleanup, or public R2 URL configuration is unavailable. |

---

#### DELETE /me/avatar

Remove the active custom avatar and fall back to the user's selected platform avatar.

### Frontend intent

Call when the user chooses "Remove custom avatar" or "Reset avatar" in profile settings.

### Authentication

Bearer token required. Account user required (share-link guest sessions rejected).

### Request

No query parameters or request body.

### Response

Status: `200 OK`

Returns the same profile shape as `GET /me` with `avatar.source = "platform"`. Degraded case: if the platform catalog row is missing, `avatar` and `avatar_url` are both `null` (still `200`).

```json
{
  "id": "7c0d4c7e-8d85-4c6a-9f5e-53f9e97f5f4f",
  "email": "user@example.com",
  "full_name": "Ada Lovelace",
  "avatar_url": "https://assets.calyphant.com/avatars/platform/owl-indigo.webp",
  "avatar": {
    "source": "platform",
    "url": "https://assets.calyphant.com/avatars/platform/owl-indigo.webp",
    "platform_avatar_slug": "owl-indigo"
  },
  "is_verified": true,
  "is_superadmin": false,
  "onboarded": true,
  "onboarded_at": "2026-01-16T10:30:00+00:00",
  "onboarding_started_at": "2026-01-15T10:30:00+00:00",
  "onboarding_completed_at": "2026-01-16T10:30:00+00:00",
  "workspace_slots_total": 1,
  "created_at": "2026-01-15T10:30:00+00:00"
}
```

### Backend behavior

- Verifies caller is an authenticated account user.
- Checks if the user has an active custom avatar. If yes, marks `custom_avatar_active = False`, clears `custom_avatar_url` and `custom_avatar_r2_key`, reverts `avatar_url` to the user's platform avatar (if set) or null, and deletes the custom avatar object from R2.
- If the user had no custom avatar, this is a no-op that returns the current profile with `200 OK`.

### Frontend behavior

- Update user avatar in UI to display the platform avatar or fallback initials.
- Disable or hide the "Remove Avatar" action button.

### Status Codes

| Code | When |
| --- | --- |
| `200` | The custom avatar object is deleted from storage, custom avatar state is cleared, and the response falls back to the platform avatar. Also returned (no-op, storage untouched) when no custom avatar was active. |
| `401` | The authorization header is missing or invalid. |
| `403` | A share-link guest session tries to delete an account avatar. |
| `404` | The authenticated active user row cannot be found. |
| `503` | Custom avatar storage cleanup fails; the persisted key is retained and avatar deletion is not completed. |

---

#### GET /me/preferences

Return the authenticated account user's UI preferences as a complete backend-shaped object. Stored preferences are treated as overrides on top of `DEFAULT_PREFERENCES`, so nested preference groups such as `notifications` always include every documented key.

### Frontend intent

Load user UI and application preferences on login or initial page render.

### Authentication

Bearer token required. Account user required (share-link guest sessions rejected).

### Request

No query parameters or request body.

### Backend behavior

- Requires an authenticated account user; share-link guest sessions are rejected.
- Does not accept a request body, query parameters, or path parameters.
- Does not mutate user state.
- Sanitizes legacy persisted preference JSON on read before response-model validation: unknown keys are ignored, invalid scalar values fall back to documented defaults, and valid partial nested notification overrides are preserved.
- Fails closed if the authenticated active user row cannot be loaded; it does not return anonymous/default preferences for a missing account row.
- Response shape is enforced by the backend response model. Unknown persisted JSONB keys are not part of the frontend contract.

### Response

Status: `200 OK`

```json
{
  "theme": "system",
  "default_schema": "public",
  "query_limit": 1000,
  "auto_save_queries": true,
  "show_row_counts": true,
  "notifications": {
    "email": true,
    "in_app": true,
    "security_alerts": true,
    "team_activity": true,
    "schema_migrations": true,
    "backup_alerts": true,
    "billing_alerts": true,
    "platform_updates": true
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `theme` | `"light"` \| `"dark"` \| `"system"` | UI theme preference. |
| `default_schema` | string | Preferred schema name for schema-aware UI defaults. |
| `query_limit` | integer | Backend-provided default row limit preference retained for compatibility. |
| `auto_save_queries` | boolean | Whether query drafts/saved-query flows should auto-save where supported. |
| `show_row_counts` | boolean | Whether table/query UI should show row-count metadata where available. |
| `notifications.email` | boolean | Email notification channel preference. |
| `notifications.in_app` | boolean | In-app notification channel preference. |
| `notifications.security_alerts` | boolean | Security alert notification preference. |
| `notifications.team_activity` | boolean | Team/workspace activity notification preference. |
| `notifications.schema_migrations` | boolean | Schema migration notification preference. |
| `notifications.backup_alerts` | boolean | Backup/restore alert notification preference. |
| `notifications.billing_alerts` | boolean | Billing notification preference. |
| `notifications.platform_updates` | boolean | Product/platform update notification preference. |

### Frontend behavior

- Apply `theme` ("light", "dark", or "system") to the root DOM document.
- Use `query_limit` as the default row limit for new SQL queries in the query editor.
- Configure notification toggles in user settings.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preferences are returned after legacy stored values are sanitized and documented defaults fill missing or invalid fields. |
| `401` | The authorization header is missing or invalid. |
| `403` | A share-link guest session tries to read account preferences. |
| `404` | The authenticated active user row cannot be found. |

---

#### PATCH /me/preferences

Update the authenticated account user's editable UI preferences. The request is validated before any database mutation; unsupported keys, `null` values, empty update bodies, and invalid values are rejected.

### Frontend intent

Save updated user preferences (e.g. changing theme, toggling notification settings).

### Authentication

Bearer token required. Account user required (share-link guest sessions rejected).

### Backend behavior

- Requires an authenticated account user; share-link guest sessions are rejected.
- Accepts only the `updates` object shown below. Unknown fields are rejected at the request boundary.
- `updates` must contain at least one supported preference field.
- `null` is not accepted for any supported field. Omit a field to leave it unchanged.
- `query_limit` is response-only compatibility data for this route and is not accepted in `PATCH /me/preferences`.
- Nested `notifications` updates are partial but must contain at least one supported notification key.
- The backend sanitizes stored legacy preferences before applying updates, persists the sanitized merged result, then returns the complete preferences response shape.

### Request

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `updates.theme` | `"light"` \| `"dark"` \| `"system"` | No | Cannot be `null` | Sets the UI theme preference. |
| `updates.default_schema` | string | No | 1-63 chars; cannot be `null` | Sets the preferred schema name for UI defaults. |
| `updates.auto_save_queries` | boolean | No | Cannot be `null` | Enables or disables auto-save behavior where supported. |
| `updates.show_row_counts` | boolean | No | Cannot be `null` | Enables or disables row-count display where supported. |
| `updates.notifications.email` | boolean | No | Cannot be `null` | Email notification channel preference. |
| `updates.notifications.in_app` | boolean | No | Cannot be `null` | In-app notification channel preference. |
| `updates.notifications.security_alerts` | boolean | No | Cannot be `null` | Security alert notification preference. |
| `updates.notifications.team_activity` | boolean | No | Cannot be `null` | Team/workspace activity notification preference. |
| `updates.notifications.schema_migrations` | boolean | No | Cannot be `null` | Schema migration notification preference. |
| `updates.notifications.backup_alerts` | boolean | No | Cannot be `null` | Backup/restore alert notification preference. |
| `updates.notifications.billing_alerts` | boolean | No | Cannot be `null` | Billing notification preference. |
| `updates.notifications.platform_updates` | boolean | No | Cannot be `null` | Product/platform update notification preference. |

```json
{
  "updates": {
    "theme": "dark",
    "notifications": {
      "email": false,
      "in_app": true
    }
  }
}
```

### Response

Status: `200 OK`

Returns the same complete preferences shape as `GET /me/preferences`.

### Frontend behavior

- Send only fields that the user explicitly changed inside the `updates` object.
- Immediately reflect preference updates in the UI state upon receiving `200 OK`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Preferences are updated and returned after stored legacy values are sanitized and documented defaults fill missing or invalid fields. |
| `401` | The authorization header is missing or invalid. |
| `403` | A share-link guest session tries to update account preferences. |
| `404` | The authenticated active user row cannot be found. |
| `422` | The body is malformed, empty, contains `null`, includes unknown fields such as `query_limit`, or contains invalid field values. |

---

## GET /me/api-keys

List the authenticated account user's active API keys for the current workspace context. The route returns key metadata only; it never returns the raw API key or stored key hash.

### Frontend intent

Display the list of configured API keys in the developer/API settings page.

### Authentication

Bearer token required (interactive JWT access token or Calyphant API key). Share-link guest sessions rejected.

### Backend behavior

- Requires `Authorization: Bearer <access_token>` or a valid Calyphant API key accepted by the shared auth dependency.
- Does not accept a request body, query parameters, or path parameters.
- Rejects share-link guest sessions because share-link guests are synthetic workspace viewers, not account users.
- Reads active API-key records owned by the authenticated account user.
- If the authenticated credential includes a workspace context, returns only active keys scoped to that workspace.
- If the authenticated credential has no workspace context, returns active keys for the authenticated account user across all workspaces.
- Includes expired-but-still-active key records so the frontend can display expiry state and allow explicit revocation.
- Returns an empty `api_keys` array when no active keys match the authenticated user and workspace scope.
- Route logic does not mutate listed API-key records, user state, workspace state, auth versions, or preferences. If the request itself is authenticated with a Calyphant API key, the shared auth dependency may update that credential's `last_used_at` before this route runs.
- Does not expose `key_hash`, raw key material, or any value that can be used as an API credential.

### Request

No request body.

### Response

Status: `200 OK`

```json
{
  "api_keys": [
    {
      "id": "0f9f5a2d-4e1e-4e7f-b4b9-01c1f8a2c4d6",
      "name": "Production CI",
      "preview": "caly_L4m9xA2pQ8z...",
      "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
      "scope": "write",
      "last_used_at": "2026-06-05T09:15:30+00:00",
      "expires_at": "2026-12-31T23:59:59+00:00",
      "created_at": "2026-06-01T12:00:00+00:00"
    }
  ]
}
```

Empty result:

```json
{
  "api_keys": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `api_keys` | array | Active API-key records visible to the authenticated user in the current workspace scope. Sorted newest first by `created_at`. |
| `api_keys[].id` | UUID string | Stable API-key record identifier used for revocation. |
| `api_keys[].name` | string | User-supplied display name for the key. |
| `api_keys[].preview` | string | Non-secret display preview generated from the key prefix. This is not usable for authentication. |
| `api_keys[].workspace_id` | UUID string | Workspace scope persisted on the API-key record. |
| `api_keys[].scope` | `"read"` \| `"write"` \| `"admin"` | Ceiling on what the key may do. Keys issued before scopes existed read `admin`. See [API key scope](#api-key-scope). |
| `api_keys[].last_used_at` | ISO 8601 datetime string \| null | Last recorded API-key use. `null` means no successful use has been recorded or the best-effort telemetry update has not run yet. |
| `api_keys[].expires_at` | ISO 8601 datetime string \| null | Expiration timestamp. `null` means the key does not expire automatically. Expired records may still be listed while active. |
| `api_keys[].created_at` | ISO 8601 datetime string | API-key creation timestamp. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | The bearer credential is valid, represents a real account user, and matching active API-key metadata is returned. The array may be empty. |
| `401` | The authorization header is missing, invalid, expired, revoked, tied to an inactive/deleted/unverified account, tied to an inactive workspace, uses the wrong JWT token type, or is an invalid/expired API key. |
| `403` | The credential is valid but represents a share-link guest session, or an API-key-authenticated account whose API access is suspended because the account is not verified. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

### Error Response Shapes

Users routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `401` | `"Authorization header missing."` | No bearer credential was provided. |
| `401` | `"Token has expired."` | The JWT `exp` has passed. |
| `401` | `"Invalid token."` | The JWT cannot be decoded or verified. |
| `401` | `"Invalid token type. Use an access token."` | A non-access JWT, such as a refresh token, is sent to this route. |
| `401` | `"User is no longer active."` | JWT state validation finds an inactive, deleted, unverified, or missing account. |
| `401` | `"User, workspace, or membership is no longer active."` | JWT state validation cannot find the claimed active workspace membership. |
| `401` | `"Token has been revoked."` | The account auth version no longer matches the JWT. |
| `401` | `"Workspace is no longer active."` | The JWT workspace context points to an inactive workspace. |
| `401` | `"Workspace token has been revoked."` | The workspace auth version no longer matches the JWT. |
| `401` | `"Invalid or expired API key."` | The bearer credential has the API-key prefix but no active, unexpired key can authenticate it. |
| `401` | `"Invalid or expired share guest session."` | The bearer credential falls through to share-link authentication but does not validate. |
| `403` | `"Share-link guests cannot perform account operations."` | A valid share-link guest session tries to list account API keys. |
| `403` | `"Account is not verified. API access is suspended."` | API-key authentication succeeds at lookup but the owning account is not verified. |
| `503` | `"Database not ready."` | JWT state validation, share-link or API-key authentication runs before the auth database session factory is ready. |

### Frontend behavior

- Render the returned `api_keys` array as metadata only; never expect this route to return a usable API key secret.
- Use `id` as the identifier for `DELETE /me/api-keys/{key_id}`.
- Use `preview` only for human recognition of an existing key.
- Treat `last_used_at: null` as "never recorded," not as proof the key has never been used. If this request is authenticated with an API key, the authenticating key's `last_used_at` may be updated by auth-side telemetry before the list is read.
- Treat `expires_at` in the past as an expired key that can remain visible until revoked.
- Scope the UI label to the active workspace when the current session has workspace context; otherwise present the list as account-wide across workspaces.
- On `401`, send the user through normal re-authentication or token refresh flow as appropriate for the credential type.
- On `403` from a share-link session, hide account API-key management because share-link guests are not account users.

### Domain behavior

`GET /me/api-keys` answers one domain question: "Which active API-key records can this authenticated account user manage in the current context?" The route intentionally exposes only revocation-safe metadata. API-key secrets are write-once visibility data returned by `POST /me/api-keys`; after creation, the backend stores only a hash and a short preview. Listing keys must therefore be useful for recognition and cleanup without becoming a credential disclosure path. Workspace context is part of the visibility boundary: when the session is workspace-scoped, the list is workspace-scoped; when the session is account-scoped, the list is account-wide.

---

## POST /me/api-keys

Create a new API key for the authenticated account user in the current workspace context. The raw key secret is returned exactly once in this response and is never stored by the backend.

### Frontend intent

Issue a new API key when the user submits the "Create API Key" form.

### Authentication

Bearer token required. Account user required (share-link guest sessions rejected).

### Backend behavior

- Requires `Authorization: Bearer <access_token>` or a valid Calyphant API key accepted by the shared auth dependency.
- Requires the authenticated credential to include a workspace context.
- Rejects share-link guest sessions because share-link guests are synthetic workspace viewers, not account users.
- Accepts a JSON body with `name`, optional `expires_at`, optional `workspace_id` and optional `scope` only; unknown fields are rejected.
- Requires `name` to be 1–120 characters.
- Requires `expires_at`, when provided, to be a future datetime.
- If `workspace_id` is provided, it must match the authenticated workspace context exactly.
- Rechecks that the authenticated user is still a member of the active workspace before creating the key. Any member may create a key of any scope; see [API key scope](#api-key-scope).
- Generates a new raw key, stores only its hash plus preview metadata, commits the API-key row, and returns the raw key once.
- Does not mutate user profile, preferences, auth versions, workspace state, or existing API keys.

### Request

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | Minimum 1 character; maximum 120 characters. | Human-readable label shown in key-management UI. |
| `expires_at` | ISO 8601 datetime string | No | Must include a timezone offset and must be in the future if provided. Accepted timezone-aware values are normalized to UTC before persistence. | `null` or omitted means the key does not expire automatically. |
| `workspace_id` | UUID string | No | Must equal the authenticated workspace context if provided. | Optional client echo of the intended workspace scope. The backend always uses the authenticated workspace after verification. |
| `scope` | `"read"` \| `"write"` \| `"admin"` | No | One of the three values. Default `"read"`. | Ceiling on what the key may do. It never lifts the key above its owner's workspace role. See [API key scope](#api-key-scope). |

```json
{
  "name": "Production CI",
  "expires_at": "2026-12-31T23:59:59+00:00",
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "scope": "write"
}
```

Minimum request:

```json
{
  "name": "Local development"
}
```

### Response

Status: `201 Created`

```json
{
  "id": "0f9f5a2d-4e1e-4e7f-b4b9-01c1f8a2c4d6",
  "name": "Production CI",
  "workspace_id": "47cc8f3c-0224-49f6-b352-4ef25fef1671",
  "scope": "write",
  "key": "caly_Zxk9Vq1pR2s3T4u5V6w7X8y9Z0a1B2c3D4e5F6g7H8i",
  "preview": "caly_Zxk9Vq1p...",
  "warning": "Save this key now. It will not be shown again."
}
```

> ⚠️ The `key` value is returned only in this creation response. The backend stores only a hash and preview, so neither `GET /me/api-keys` nor any later route can recover the raw key.

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Stable API-key record identifier used for future revocation. |
| `name` | string | Stored display name. |
| `workspace_id` | UUID string | Verified workspace scope persisted on the key. |
| `scope` | `"read"` \| `"write"` \| `"admin"` | Scope stored on the key; `"read"` when the request omitted it. |
| `key` | string | Raw API key secret. Display once, copy once, and treat as credential material. |
| `preview` | string | Non-secret display preview stored for recognition. Not usable for authentication. |
| `warning` | string | Human-facing reminder that the raw key cannot be retrieved later. |

### Status Codes

| Code | When |
| --- | --- |
| `201` | The bearer credential is valid, the request body is valid, workspace scope is verified, and the key is created. |
| `400` | The credential is valid but has no workspace context, so the backend cannot determine the new key's workspace scope. |
| `401` | The authorization header is missing, invalid, expired, revoked, tied to an inactive/deleted/unverified account, tied to an inactive workspace, uses the wrong JWT token type, or is an invalid/expired API key. |
| `403` | The credential is valid but represents a share-link guest session, the requested `workspace_id` differs from the authenticated workspace, the user is not a member of the active workspace (`INSUFFICIENT_ROLE`), or API-key access is suspended because the account is not verified. |
| `422` | The request body is malformed, missing `name`, contains unknown fields, has an invalid `name`, has an invalid UUID/datetime shape, sends timezone-less `expires_at`, or sends `expires_at` that is not in the future. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

### Error Response Shapes

Users routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `400` | `"Workspace context is required."` | The authenticated credential does not include a workspace context. |
| `401` | `"Authorization header missing."` | No bearer credential was provided. |
| `401` | `"Token has expired."` | The JWT `exp` has passed. |
| `401` | `"Invalid token."` | The JWT cannot be decoded or verified. |
| `401` | `"Invalid token type. Use an access token."` | A non-access JWT, such as a refresh token, is sent to this route. |
| `401` | `"User is no longer active."` | JWT state validation finds an inactive, deleted, unverified, or missing account. |
| `401` | `"User, workspace, or membership is no longer active."` | JWT state validation cannot find the claimed active workspace membership. |
| `401` | `"Token has been revoked."` | The account auth version no longer matches the JWT. |
| `401` | `"Workspace is no longer active."` | The JWT workspace context points to an inactive workspace. |
| `401` | `"Workspace token has been revoked."` | The workspace auth version no longer matches the JWT. |
| `401` | `"Invalid or expired API key."` | The bearer credential has the API-key prefix but no active, unexpired key can authenticate it. |
| `401` | `"Invalid or expired share guest session."` | The bearer credential falls through to share-link authentication but does not validate. |
| `403` | `"Share-link guests cannot perform account operations."` | A valid share-link guest session tries to create an account API key. |
| `403` | `"Account is not verified. API access is suspended."` | API-key authentication succeeds at lookup but the owning account is not verified. |
| `403` | `"API key scope cannot differ from the authenticated workspace."` | `workspace_id` is present and differs from the authenticated workspace context. |
| `403` | `{"code": "INSUFFICIENT_ROLE", "message": "Not a member of the requested workspace.", "required_role": "viewer", "current_role": null, ...}` | Current membership/active-workspace verification fails before persistence. This is the only `INSUFFICIENT_ROLE` the route returns: it means "not a member", never "role too low for this scope". |
| `422` | FastAPI validation error array | The body is malformed, missing required fields, contains unknown fields, has invalid field types, violates `name` length, sends timezone-less `expires_at`, or sends `expires_at` that is not in the future. |
| `503` | `"Database not ready."` | JWT state validation, share-link or API-key authentication runs before the auth database session factory is ready. |

### Frontend behavior

- Show the raw `key` once immediately after successful creation; do not assume it can be fetched again.
- Require the user to copy/store the key before leaving the success view, because later key-management views receive only `preview` metadata.
- Treat `preview` as display-only and never as credential material.
- Send `workspace_id` only as an explicit scope confirmation; do not use it to switch scopes. Workspace switching must happen through authentication/session context, not request-body override.
- Do not send unknown fields. The backend rejects them instead of silently ignoring client mistakes.
- If the user sets an expiry, send a future ISO 8601 datetime with an explicit timezone offset, preferably UTC (`Z` or `+00:00`). For a non-expiring key, omit `expires_at` or send `null`.
- After `201`, keep the response in a one-time secret display state, then refetch `GET /me/api-keys` before updating the persistent key list. Do not insert the `POST` response directly into the list because it omits list-only metadata such as `last_used_at`, `expires_at`, and `created_at`.
- On `400` with `"Workspace context is required."`, require the user to select or enter a workspace-backed session before retrying.
- On `403` from cross-workspace scope mismatch, refresh the active workspace context instead of retrying with a different body value.

### Domain behavior

`POST /me/api-keys` creates a machine credential for the authenticated account user inside the current workspace boundary. The raw secret is transient output: it exists to cross the backend/frontend boundary exactly once, then the backend's durable state becomes hash-plus-preview metadata. This keeps API-key management reversible for revocation and recognition while making credential recovery impossible by design. Workspace scope is derived from authenticated context, not client authority; the optional `workspace_id` field can confirm intent but cannot expand or redirect the scope.

### API key scope

A key carries two limits, and a request with it succeeds only if both allow it:

1. **Scope**, fixed when the key is created: `read`, `write` or `admin`.
2. **The owner's workspace role**, read from the membership table on every request.

The effective permission is the lower of the two. Scopes map to roles as `read` = viewer, `write` = editor, `admin` = admin and owner.

**Who may create each scope.** Any member of the workspace (`viewer`, `editor`, `admin` or `owner`) may create a key of any scope. Creation does not compare the scope with the caller's role, because a scope above the role grants nothing: a viewer's `admin` key still acts as a viewer.

| Owner's role | `read` key acts as | `write` key acts as | `admin` key acts as |
| --- | --- | --- | --- |
| `viewer` | viewer | viewer | viewer |
| `editor` | viewer | editor | editor |
| `admin` | viewer | editor | admin |
| `owner` | viewer | editor | owner |

**When each check runs.**

- At creation: only membership. A non-member gets `403 INSUFFICIENT_ROLE` with `current_role: null`.
- On every use: the key must be active and unexpired, and its owner must still be a member of an active workspace, or authentication fails with `401`. The route then checks the owner's current role (`403 INSUFFICIENT_ROLE`) and the key's scope (`403 API_KEY_SCOPE_INSUFFICIENT`).
- Because the role is read live, a role change takes effect on existing keys at once: demoting the owner narrows every key they hold, and promoting them widens a key up to its scope without reissuing it. Removing the owner from the workspace makes their keys stop authenticating.
- The scope never changes after creation. To change it, create a new key and revoke the old one.

> ⚠️ The scope check runs on routes that run statements or change schema, data, migrations, backups, monitoring or audit settings (the routes that declare `API_KEY_SCOPE_INSUFFICIENT`). `POST /me/api-keys` does not check the calling key's scope, so a request authenticated with a `read` key can create an `admin` key; that key is still capped by the owner's role.

---

## DELETE /me/api-keys/{key_id}

Revoke an API key owned by the authenticated account user. Revocation is a soft delete: the API-key row remains for ownership/audit continuity, but `is_active` is set to `false` so the key can no longer authenticate future requests.

### Frontend intent

Revoke an API key when the user clicks "Revoke" or "Delete" in the API key management table.

### Authentication

Bearer token required. Account user required (share-link guest sessions rejected).

### Backend behavior

- Requires `Authorization: Bearer <access_token>` or a valid Calyphant API key accepted by the shared auth dependency.
- Accepts `key_id` as the only route input.
- Does not accept a request body or query parameters.
- Rejects malformed `key_id` values before route logic runs.
- Rejects share-link guest sessions because share-link guests are synthetic workspace viewers, not account users.
- Looks up the target key by both `key_id` and the authenticated account user's `id`.
- Does not reveal whether a missing key ID belongs to another account; non-owned and nonexistent keys both return `404`.
- Authorizes revocation by account ownership, not by client-provided workspace data.
- Sets the owned key's `is_active` flag to `false` and commits the change.
- Returns `204 No Content` when the owned key exists, including when it was already inactive before the request.
- Does not delete the API-key row, expose key hash/raw key material, mutate user profile, mutate preferences, or rotate auth versions.

### Path Parameters

| Parameter | Type | Required | Notes |
| --- | --- | --- | --- |
| `key_id` | UUID string | Yes | API-key record identifier returned by `GET /me/api-keys` or `POST /me/api-keys`. |

### Request

No request body.

### Response

Status: `204 No Content`

No response body.

```txt
(empty body)
```

### Status Codes

| Code | When |
| --- | --- |
| `204` | The bearer credential is valid, represents a real account user, and an API-key row owned by that account exists for `key_id`. The key is inactive after the request. |
| `401` | The authorization header is missing, invalid, expired, revoked, tied to an inactive/deleted/unverified account, tied to an inactive workspace, uses the wrong JWT token type, or is an invalid/expired API key. |
| `403` | The credential is valid but represents a share-link guest session, or an API-key-authenticated account whose API access is suspended because the account is not verified. |
| `404` | No API-key row with `key_id` exists for the authenticated account user. This includes keys owned by another user. |
| `422` | `key_id` is not a valid UUID. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

### Error Response Shapes

Users routes do not currently expose a stable application error-code enum. The frontend must branch on HTTP status plus the FastAPI `detail` value.

| HTTP | `detail` shape | When |
| --- | --- | --- |
| `401` | `"Authorization header missing."` | No bearer credential was provided. |
| `401` | `"Token has expired."` | The JWT `exp` has passed. |
| `401` | `"Invalid token."` | The JWT cannot be decoded or verified. |
| `401` | `"Invalid token type. Use an access token."` | A non-access JWT, such as a refresh token, is sent to this route. |
| `401` | `"User is no longer active."` | JWT state validation finds an inactive, deleted, unverified, or missing account. |
| `401` | `"User, workspace, or membership is no longer active."` | JWT state validation cannot find the claimed active workspace membership. |
| `401` | `"Token has been revoked."` | The account auth version no longer matches the JWT. |
| `401` | `"Workspace is no longer active."` | The JWT workspace context points to an inactive workspace. |
| `401` | `"Workspace token has been revoked."` | The workspace auth version no longer matches the JWT. |
| `401` | `"Invalid or expired API key."` | The bearer credential has the API-key prefix but no active, unexpired key can authenticate it. |
| `401` | `"Invalid or expired share guest session."` | The bearer credential falls through to share-link authentication but does not validate. |
| `403` | `"Share-link guests cannot perform account operations."` | A valid share-link guest session tries to revoke an account API key. |
| `403` | `"Account is not verified. API access is suspended."` | API-key authentication succeeds at lookup but the owning account is not verified. |
| `404` | `"API key not found."` | The key does not exist or is not owned by the authenticated account user. |
| `422` | FastAPI validation error array | `key_id` is not a valid UUID. |
| `503` | `"Database not ready."` | JWT state validation, share-link or API-key authentication runs before the auth database session factory is ready. |

### Frontend behavior

- Use the `id` returned by `GET /me/api-keys` or `POST /me/api-keys` as `key_id`.
- Send no request body.
- On `204`, remove the key from active-key UI immediately or refetch `GET /me/api-keys`.
- Treat `404` as terminal for that visible key: it is already gone from this account's active management surface or never belonged to the account.
- Do not show another user's key existence based on `404`; the response intentionally collapses nonexistent and non-owned keys.
- If the revoked key is the same API key currently authenticating the frontend/API client, expect subsequent requests with that key to fail authentication.
- On `403` from a share-link session, hide API-key management because share-link guests are not account users.

### Domain behavior

`DELETE /me/api-keys/{key_id}` turns an existing machine credential off without erasing its record. The domain chooses soft revocation over physical deletion so authentication can fail deterministically while ownership and historical metadata remain inspectable. The authorization boundary is account ownership: a caller may only revoke keys whose `user_id` matches the authenticated account user. A successful response means the key is inactive after the request, not that a row was physically removed.

---

## DELETE /me/api-keys

Revoke every active API key owned by the authenticated account user. Use this after a suspected key leak, or when logging out everywhere is not what is wanted: `POST /auth/logout/all` already invalidates API keys via the auth-version check, but this kills the keys without ending other sessions. Returns the number of keys revoked.

### Frontend intent

Revoke all API keys when the user clicks "Revoke all keys" in the API key management table, for example after a suspected leak.

### Authentication

Bearer <redacted> required. Account user required (share-link guest sessions rejected).

### Backend behavior

- Requires `Authorization: Bearer <access_token>` or a valid Calyphant API key accepted by the shared auth dependency.
- Accepts no route input, request body, or query parameters.
- Rejects share-link guest sessions because share-link guests are synthetic workspace viewers, not account users.
- Sets every active key owned by the authenticated account user's `is_active` flag to `false` and commits the change.
- Does not delete API-key rows, expose key hash/raw key material, mutate user profile, mutate preferences, or rotate auth versions.
- A key revoked here can never authenticate again; the owner must mint a new key with `POST /me/api-keys` if automation still needs one.

### Request

No request body.

### Response

Status: `200 OK`

```json
{
  "revoked": 2
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `revoked` | integer | Number of active API keys revoked by this request. `0` when the account had no active keys. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | The bearer <redacted> is valid and represents a real account user. All active keys owned by that account are inactive after the request. |
| `401` | The authorization header is missing, invalid, expired, revoked, tied to an inactive/deleted/unverified account, tied to an inactive workspace, uses the wrong JWT token type, or is an invalid/expired API key. |
| `403` | The credential is valid but represents a share-link guest session, or an API-key-authenticated account whose API access is suspended because the account is not verified. |
| `503` | `AUTH_UNAVAILABLE`: authentication (JWT, share-link or API key) cannot validate current auth state because the database is not ready. |

### Frontend behavior

- Send no request body.
- On `200`, remove all keys from active-key UI immediately or refetch `GET /me/api-keys`.
- If the revoked keys include the API key currently authenticating the frontend/API client, expect subsequent requests with that key to fail authentication.
- On `403` from a share-link session, hide API-key management because share-link guests are not account users.

### Domain behavior

`DELETE /me/api-keys` is the explicit "revoke all my API keys" action. Logout-all already invalidates keys (each key records the auth versions in force when minted, and verification refuses a key whose recorded versions no longer match), but this route kills the keys without ending the caller's other sessions. The authorization boundary is account ownership, same as the single-key route.

---

### Changelog

| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-12-16 | Added | No | `DELETE /me/api-keys` revokes every active API key owned by the authenticated account user and returns `{"revoked": N}`. Logout-all (`POST /auth/logout/all`) already invalidates API keys via the auth-version check; this route kills the keys without ending other sessions. |
| 2026-12-04 | Contract | No | The plain errors of the user routes carry a code from one closed set (`UserErrorCode`), such as `USER_NOT_FOUND`, `API_KEY_NOT_FOUND`, `AVATAR_TOO_LARGE`, `AVATAR_TYPE_UNSUPPORTED` or `SOLE_OWNER_BLOCKS_DELETION`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Role refusals keep their own codes. |
| 2026-11-23 | Documentation | No | Documented the API key `scope` field (`read`, `write`, `admin`, default `read`) on `POST /me/api-keys` and `GET /me/api-keys`, and the rule: any member may create any scope, the effective permission is the lower of scope and the owner's live workspace role, and `INSUFFICIENT_ROLE` on creation means "not a member". See [API key scope](#api-key-scope). |
| 2026-11-22 | Contract | No | `403`s carry codes: `SHARE_GUEST_FORBIDDEN`, `ACCOUNT_TOKEN_REQUIRED` (account deletion), `WORKSPACE_SCOPE_MISMATCH` and `INSUFFICIENT_ROLE` (API key creation). See [Coded 403s](./teams.md#coded-403s). |
| 2026-11-19 | Added | No | `GET /me/onboarding` and `POST /me/onboarding/complete`. Onboarding is derived from a chosen name and a connection in a workspace the user belongs to; the Done button stamps `onboarded`, `onboarded_at` and `onboarding_completed_at`. |
| 2026-09-14 | Contract | No | `DELETE /me` now returns `409` and blocks deletion when the caller is the sole active owner of one or more active workspaces, mirroring the existing sole-owner block on `DELETE /workspaces/{workspace_id}/leave` in the Teams domain. |
| 2026-06-02 | Documentation | No | Documented `GET /me` request behavior, response shape, status codes, error response shapes, frontend contract, and domain behavior. |
| 2026-06-02 | Contract | No | Documented and enforced `DELETE /me` as an interactive-access-token-only account deletion route. |
| 2026-06-03 | Contract | Yes | Reworked profile/avatar contracts: `PATCH /me` now rejects empty bodies, nulls, unknown fields, and arbitrary avatar URLs; added platform avatar choices, custom avatar upload, and custom avatar deletion fallback behavior. |
| 2026-06-03 | Contract | No | Documented `DELETE /me` custom avatar storage cleanup: deletion removes the R2 object before clearing the persisted key, and cleanup failure returns `503` without completing account deletion. |
| 2026-06-03 | Contract | No | Documented preference read-side legacy sanitization so invalid stored JSON falls back to documented defaults instead of causing response validation failures. |
| 2026-06-03 | Contract | No | Documented `POST /me/avatar` storage upload failures as explicit `503` responses. |
| 2026-06-03 | Contract | No | Documented custom avatar replacement/deletion cleanup failures as explicit `503` responses that preserve the persisted old avatar key. |
| 2026-06-04 | Contract | No | Documented account deletion avatar cleanup ordering: the account row commits before object deletion, and the persisted key is cleared only after cleanup succeeds. |
| 2026-06-04 | Contract | No | Clarified `POST /me/avatar` multipart upload scope: the file limit remains 5MB, with ingress allowance only for normal multipart envelope overhead. |
| 2026-06-05 | Documentation | No | Documented `GET /me/api-keys` request behavior, workspace scoping, metadata-only response shape, status codes, error response shapes, frontend contract, and domain behavior. |
| 2026-06-05 | Documentation | No | Documented `POST /me/api-keys` request behavior, validation constraints, one-time raw-key response shape, status codes, error response shapes, frontend contract, and domain behavior. |
| 2026-06-05 | Documentation | No | Documented `DELETE /me/api-keys/{key_id}` request behavior, soft-revocation semantics, `204` response shape, status codes, error response shapes, frontend contract, and domain behavior. |
| 2026-06-05 | Documentation | No | Completed the Users API top-level authentication and error-response guidance, and ordered the changelog oldest first. |
| 2026-06-05 | Documentation | No | Corrected API-key documentation to note auth-side `last_used_at` telemetry and require refetching the key list after creation instead of inserting the one-time creation response directly. |
| 2026-06-05 | Contract | No | Enforced and documented timezone-explicit API-key expiration values, with accepted aware datetimes normalized to UTC before persistence. |
| 2026-10-06 | Documentation | No | Fixed `GET /me` and `PATCH /me` response shapes: added the five always-serialized `UserResponse` fields the examples omitted (`onboarded`, `onboarded_at`, `onboarding_started_at`, `onboarding_completed_at`, `workspace_slots_total`). Qualified the `GET /me` "does not mutate" claim with the auth-dependency `last_used_at` telemetry write. Added `500`/`503` auth-layer rows and literal `422` detail strings to `PATCH /me`. Documented `GET /avatar-options` auth options, empty-catalog `200`, and `500`/`503` rows. Documented the second `413` shape on `POST /me/avatar` (middleware ingress cap), extra-form-field tolerance, the `DELETE /me/avatar` no-op `200` and null-avatar degraded case. |
| 2026-11-19 | Contract | No | API key list and create routes declare response schemas. Wire shapes unchanged. |
| 2026-11-19 | Added | No | `is_superadmin` on `UserResponse` (`GET /me`, `PATCH /me`). |
