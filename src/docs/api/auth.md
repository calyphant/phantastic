# Auth

## Overview

The Auth domain is where the frontend starts, proves, renews, changes, and repairs user identity. It covers registration, email verification, login, logout (single session and all sessions), token refresh, password reset, authenticated password change, and two-step email change flows.

Auth does not silently pick a workspace for the user. Login and refresh without an explicit workspace return account-scoped tokens; the frontend must choose a workspace intentionally and request a workspace-scoped token when it needs one.

Public Auth routes still have security boundaries: they validate request shape, rate-limit sensitive actions, avoid account enumeration where needed, and use generic responses for recovery/change flows that should not expose account state.

## Base URL

```
/api/v1/auth
```

All routes in this file are relative to this base. Prefix it with the active API host for absolute URLs.

## Authentication

Auth routes are entry points for getting or repairing credentials, so the routes in this file are public unless a route section says otherwise. Public does not mean unprotected: these routes still validate request bodies, rate-limit sensitive flows, avoid account enumeration, and return generic messages where needed.

Protected routes in other domains use the access token returned by this domain:

```http
Authorization: Bearer <access_token>
```

Access tokens can be account-scoped or workspace-scoped. A workspace-scoped token is only valid for the workspace claim inside the token; the frontend must not reuse it against another workspace.

Access tokens returned by Auth are interactive user credentials. They are different from Calyphant API keys and share-link guest sessions. Destructive account routes such as `DELETE /api/v1/users/me` require an interactive access token and reject API-key credentials even when the API key belongs to the same account.

### Token Revocation vs. Expiry

Every protected route (including the `teams` WebSocket, which closes with code `4003`) can reject a request with `401` because the token is either **expired** or **revoked**. These require different frontend recovery:

| Cause | Detail string | Recovery |
| --- | --- | --- |
| Access token expired | `"Token has expired."` | Call `POST /refresh` with the stored refresh token. This is expected to succeed. |
| `user_auth_version` bumped (e.g. password change, logout-all, refresh token replay detected) | `"Token has been revoked."` | Do **not** call `POST /refresh` — the refresh token embeds the same stale `user_auth_version` and will itself fail with `"Refresh token has been revoked."` (see `POST /refresh` below). Discard all stored tokens and send the user through full re-login. |
| `workspace_auth_version` bumped (e.g. billing plan change, workspace membership change) | `"Workspace token has been revoked."` | The account-level session is still valid, but the workspace-scoped token is not. Re-issue a workspace-scoped token via `POST /refresh` with the same `workspace_id` — the refresh token's `workspace_auth_version` claim is validated the same way, so this itself may return `"Refresh token has been revoked."` if it also predates the bump. If refresh fails, fall back to full re-login. |

In short: a `401`/`4003` alone does not tell you whether `POST /refresh` will help. Only attempt refresh once; if it also fails with a `"...has been revoked."` detail, stop and re-authenticate from scratch instead of looping.

### Headers

| Header | Required | Description |
| --- | --- | --- |
| `Content-Type` | Yes for routes with bodies | Must be `application/json` for every route in this file. |
| `Authorization` | Only for authenticated routes | Use `Authorization: Bearer <access_token>` on `POST /change-password` and `POST /change-email/request`. Do not send it on public token/recovery routes unless a route section explicitly says otherwise. |
| `X-Forwarded-For` / `X-Real-IP` | Platform/proxy-managed | Used by the backend to key public/auth-sensitive rate limits ONLY when the deployment configures `RATE_LIMIT_CLIENT_IP_HEADER` (and then only the entry `RATE_LIMIT_TRUSTED_PROXY_HOPS` from the right). With no header configured the socket peer is used and caller-supplied forwarding headers are ignored. Frontend clients should not invent or spoof these headers. |

### Error Codes

Auth refusals use the standard error envelope with a stable `code` from the published `AuthErrorCode` set, a human `message`, and the same two repeated in `detail` (`detail.code`, `detail.message`). A refusal that is only a plain message answers `code: "HTTP_ERROR"` with `detail: null`. Branch on `code`, never on the message text. Every body also carries `request_id`.

Two codes are shared by every route that is rate limited: `429` answers `RATE_LIMITED`, and a rate limiter that cannot reach Redis fails closed with `503` and `AUTH_UNAVAILABLE`.

| Validation `detail[]` | `422` | Request JSON is malformed, required fields are missing, or shared field bounds are violated (`email <= 255`, password `8–128`, opaque token `1–128`, refresh token `1–4096`). |
| Coded envelope with `detail.code` | `400`, `401`, `403`, `404`, `409`, `429`, `500`, `503` | Every route failure other than validation: invalid tokens, invalid credentials, inactive accounts, rate limits, and temporary dependency failure. Each route lists its codes below. |
| `detail.requires_verification` on the coded envelope | `403` | Registration-time flows (not login): the frontend enters the verification-waiting state from `POST /register` / `POST /resend-verification`. Login itself never discloses pending/unverified state — a pending or unverified account that proves the password gets the same generic `401 INVALID_CREDENTIALS` as a wrong password. |
| Token response | `200`, `201` | Login, verify-email, refresh, and change-password return `access_token`, `refresh_token`, and `token_type`. |
| No body | `204` | Forgot-password, reset-password, email-change confirmation, logout, and logout-all complete without a response body. |

---

#### POST /register `[public]`

Starts account creation by placing the registration in a pending email-verification state; the permanent user and default workspace are not created until `POST /verify-email` succeeds.

**Frontend intent**

Use this route when a visitor submits the sign-up form for the first time, or submits it again because they want a fresh verification email. After a successful response, show a check-your-inbox screen and do not move the user into the app shell.

**Authentication**

Public. Do not send an `Authorization` header for this route.

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `email` | string | Yes | Valid email address, max 255 chars | The backend normalizes this to lowercase before storing pending state. The frontend must use the same 255-char max or a smaller max. |
| `password` | string | Yes | 8–128 chars | Sent only during registration. The backend hashes it before storing pending state. Never log it client-side. |
| `full_name` | string | Yes | 1–120 chars | Required display name. The frontend must use the same 120-char max or a smaller max, and must reject empty values. The workspace name is derived from this on account creation. |

```json
{
  "email": "ada@example.com",
  "password": "correct horse battery staple",
  "full_name": "Ada Lovelace"
}
```

**Response**

Status: `202 Accepted`

The response is intentionally the same whether the email starts a new pending registration or already belongs to an active account. The frontend must not use this response to decide whether an account exists.

```json
{
  "message": "If the email is valid, a verification link has been sent.",
  "requires_verification": true
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `message` | string | Safe UI text. Display it as a generic check-your-inbox message. Do not branch on the exact wording. |
| `requires_verification` | boolean | Always `true` on `202`. Tells the frontend to show the email-verification waiting state. |

**Backend behavior**

- The route does not create the permanent `users` row.
- The route does not create a workspace.
- The backend stores one pending registration fact for the normalized email with a 24-hour verification window.
- If the same email registers again before verification, the newest pending token replaces the previous one.
- Before enqueueing the verification email, the backend confirms the token being emailed is still the current token for that email. If a concurrent newer registration has already replaced it, the stale email is not sent.
- Verification email enqueue is bounded and observable. If the backend cannot enqueue the email when it is required, the route fails instead of pretending the email was sent.

**Frontend behavior**

- On `202`, show a check-your-inbox screen.
- Do not log the user in.
- Do not redirect to a workspace or dashboard.
- Do not reveal account existence based on this route.
- If the user says they did not receive the email, use `POST /resend-verification`.
- Enforce `email <= 255`, `password` length `8–128`, and `full_name <= 120` in the form before submitting. Backend validation still remains authoritative.

**Status Codes**

| Code | When |
| --- | --- |
| `202 Accepted` | The request was accepted. This is returned for both new pending registrations and already-existing active accounts. |
| `422 Unprocessable Entity` | The JSON body is malformed or a field violates validation, including invalid email format, password shorter than 8 chars, password longer than 128 chars, email longer than 255 chars, a missing or empty full name, or a full name longer than 120 chars. |
| `429 Too Many Requests` | Registration is temporarily rate-limited for the client IP. Code `RATE_LIMITED`, message `"Registration temporarily unavailable. Please try again shortly."` |
| `503 Service Unavailable` | Redis-backed rate limiting is unavailable, or the verification email could not be durably enqueued when required. Detail is `"Registration temporarily unavailable. Please try again shortly."` for Redis unavailability, or `"Email dispatch temporarily unavailable. Please try again shortly."` for email enqueue failure. |

**Error Response Shape**

FastAPI validation errors use the standard validation response body:

```json
{
  "detail": [
    {
      "type": "string_too_long",
      "loc": ["body", "full_name"],
      "msg": "String should have at most 120 characters",
      "input": "...",
      "ctx": {"max_length": 120}
    }
  ]
}
```

Rate limiting answers `429` with `RATE_LIMITED` and Redis unavailability answers `503` with `AUTH_UNAVAILABLE`. Both carry the same message on this route, so branch on `code`, not on the text. The `429` body:

```json
{
  "error": "Registration temporarily unavailable. Please try again shortly.",
  "code": "RATE_LIMITED",
  "detail": {
    "code": "RATE_LIMITED",
    "message": "Registration temporarily unavailable. Please try again shortly."
  },
  "request_id": "6c1f..."
}
```

Email enqueue failures use a different code:

```json
{
  "error": "Email dispatch temporarily unavailable. Please try again shortly.",
  "code": "EMAIL_DISPATCH_UNAVAILABLE",
  "detail": {
    "code": "EMAIL_DISPATCH_UNAVAILABLE",
    "message": "Email dispatch temporarily unavailable. Please try again shortly."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and field validation details only.

---

#### POST /verify-email `[public]`

Confirms ownership of the email verification link, creates the permanent account and default workspace, then returns the first token pair for entering the app.

**Frontend intent**

Use this route only when the user opens or submits the verification link received after `POST /register` or `POST /resend-verification`. A successful response means the user is now verified, has a default workspace, and can be moved into the authenticated app shell.

**Authentication**

Public. Do not send an `Authorization` header for this route. The verification token in the body is the proof for this route.

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `token` | string | Yes | 1–128 chars; only `A-Z`, `a-z`, `0-9`, `_`, `-` | Verification token from the email link. The frontend must send the token exactly as received, without URL-decoding into a different value or adding whitespace. |

```json
{
  "token": "oREfVY3k5dRr1FQ6Pc8g7nV1V0pGmF0GgNv5TQ"
}
```

**Response**

Status: `201 Created`

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `access_token` | string | JWT access token. It is workspace-scoped to the default workspace created during verification. Use it as `Authorization: Bearer <access_token>` for protected routes. |
| `refresh_token` | string | Redis-backed, single-use refresh token. Store it securely and use `POST /refresh` when the access token needs rotation. |
| `token_type` | string | Always `bearer`. |

**Backend behavior**

- The route rate-limits verification attempts by client IP before touching pending verification state.
- The backend claims the pending verification token before creating any database rows. A second request using the same token while the first request is still running receives `409`.
- The claim does not delete the pending token while database work is running. If database work fails before commit, the claim is released so the user can retry the same link.
- The token must still be the current token for that email. Older tokens replaced by a newer registration or resend are rejected.
- On success, the backend creates the permanent user, creates the default workspace, creates the owner membership, commits that database state once, clears pending Redis verification state, best-effort enqueues the welcome email, and returns tokens.
- If a permanent account already exists for the email by the time verification runs, pending Redis state is cleared and the route returns an error instead of replaying the token.

**Frontend behavior**

- On `201`, store the returned token pair and redirect into the app.
- Treat the returned access token as already workspace-scoped to the newly created default workspace.
- On `400 Verification token is invalid or has expired.`, show an expired/invalid-link state and offer `POST /resend-verification`.
- On `409`, show a short “verification already in progress” message and retry after a brief delay. Do not ask the user to register again immediately.
- Do not try to reuse the verification token after a successful `201`; it is cleared server-side.

**Status Codes**

| Code | When |
| --- | --- |
| `201 Created` | Email verification succeeded. The permanent user, default workspace, and owner membership now exist, and the response contains tokens. |
| `400 Bad Request` | The token is invalid, expired, no longer current, or the account has already been solidified. Detail is `"Verification token is invalid or has expired."` for token failures, or `"Account already exists and is verified."` if the permanent account was created by a concurrent flow. |
| `409 Conflict` | Another request is already verifying the same token. Code `VERIFICATION_IN_PROGRESS`, message `"Verification is already in progress. Please retry shortly."` |
| `422 Unprocessable Entity` | The JSON body is malformed or `token` violates validation: missing, empty, longer than 128 chars, or contains characters outside `A-Z`, `a-z`, `0-9`, `_`, `-`. |
| `429 Too Many Requests` | Verification attempts are temporarily rate-limited for the client IP. Code `RATE_LIMITED`, message `"Too many verification attempts."` |
| `503 Service Unavailable` | Redis-backed rate limiting is unavailable, so verification fails closed before token processing. Code `AUTH_UNAVAILABLE`, message `"Verification temporarily unavailable. Please try again shortly."` |

**Error Response Shape**

FastAPI validation errors use the standard validation response body:

```json
{
  "detail": [
    {
      "type": "string_pattern_mismatch",
      "loc": ["body", "token"],
      "msg": "String should match pattern '^[A-Za-z0-9_-]+$'",
      "input": "bad.token",
      "ctx": {"pattern": "^[A-Za-z0-9_-]+$"}
    }
  ]
}
```

Operational failures use the coded error envelope:

```json
{
  "error": "Verification token is invalid or has expired.",
  "code": "VERIFICATION_TOKEN_INVALID",
  "detail": {
    "code": "VERIFICATION_TOKEN_INVALID",
    "message": "Verification token is invalid or has expired."
  },
  "request_id": "6c1f..."
}
```

Concurrent account creation uses a different code:

```json
{
  "error": "Account already exists and is verified.",
  "code": "ACCOUNT_ALREADY_VERIFIED",
  "detail": {
    "code": "ACCOUNT_ALREADY_VERIFIED",
    "message": "Account already exists and is verified."
  },
  "request_id": "6c1f..."
}
```

Rate-limit failures use the coded error envelope:

```json
{
  "error": "Too many verification attempts.",
  "code": "RATE_LIMITED",
  "detail": {
    "code": "RATE_LIMITED",
    "message": "Too many verification attempts."
  },
  "request_id": "6c1f..."
}
```

Redis rate-limit unavailability returns:

```json
{
  "error": "Verification temporarily unavailable. Please try again shortly.",
  "code": "AUTH_UNAVAILABLE",
  "detail": {
    "code": "AUTH_UNAVAILABLE",
    "message": "Verification temporarily unavailable. Please try again shortly."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and `detail` only.

---

#### POST /resend-verification `[public]`

Requests another verification email for an existing pending registration without revealing whether the email belongs to a pending, verified, or unknown account.

**Frontend intent**

Use this route from the check-your-inbox screen when the user says the verification email did not arrive or the previous email link is no longer usable. The route is only for email-verification recovery; it does not register a new password, create a user, create a workspace, or log the user in.

**Authentication**

Public. Do not send an `Authorization` header for this route.

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `email` | string | Yes | Valid email address, max 255 chars | Email address from the pending registration flow. The backend normalizes it to lowercase before rate limiting and lookup. The frontend must use the same 255-char max or a smaller max. |

```json
{
  "email": "ada@example.com"
}
```

**Response**

Status: `202 Accepted`

The response is intentionally generic. It is the same when the email has a current pending registration, is already verified, is unknown, or has unusable pending state.

```json
{
  "message": "If the email is unverified, a new link has been sent."
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `message` | string | Safe UI text. Display it as a generic resend confirmation. Do not use it to infer whether an account or pending registration exists. |

**Backend behavior**

- The route rate-limits by client IP plus normalized email before checking account or pending-registration state.
- If the email already belongs to a permanent user, the backend returns the generic `202` response and does not enqueue a verification email.
- If no current pending registration exists, the backend returns the generic `202` response and does not enqueue a verification email.
- If pending Redis state is missing, malformed, or points at a payload for a different email, the backend returns the generic `202` response and does not enqueue an unusable verification email.
- If a current pending registration exists, the backend reuses the current verification token; it does not create a new registration token from this route.
- Before enqueueing the email, the backend confirms the token is still the current token for the email. If another registration request replaced it first, this route skips the stale email and still returns `202`.
- Verification email enqueue is bounded and best-effort for this route. If enqueue fails, the user still receives the generic `202` response; the failure is logged by the auth email enqueue boundary.

**Frontend behavior**

- On `202`, show the same resend-confirmation/check-your-inbox state for every email.
- Do not reveal whether the email is registered, pending verification, already verified, or unknown.
- Start a resend cooldown in the UI after `202`; the backend comment expects roughly a 60-second countdown before another click.
- Do not change the user's login state or navigate into the app.
- If the user receives multiple verification emails, tell them to use the newest email. Older links may have been replaced by newer pending-registration state.
- Enforce `email <= 255` in the form before submitting. Backend validation remains authoritative.

**Status Codes**

| Code | When |
| --- | --- |
| `202 Accepted` | The resend request was accepted. This is returned for pending, verified, unknown, missing-payload, and stale-payload cases. |
| `422 Unprocessable Entity` | The JSON body is malformed, `email` is missing, `email` is not a valid email address, or `email` is longer than 255 chars. |
| `429 Too Many Requests` | Resend attempts are temporarily rate-limited for this client IP and email. Code `RATE_LIMITED`, message `"Too many resend requests."` |
| `503 Service Unavailable` | Redis-backed rate limiting is unavailable, so resend fails closed before account or pending-registration lookup. Code `AUTH_UNAVAILABLE`, message `"Resend verification temporarily unavailable. Please try again shortly."` |

**Error Response Shape**

FastAPI validation errors use the standard validation response body:

```json
{
  "detail": [
    {
      "type": "value_error",
      "loc": ["body", "email"],
      "msg": "value is not a valid email address",
      "input": "not-an-email"
    }
  ]
}
```

Operational failures use the coded error envelope:

```json
{
  "error": "Too many resend requests.",
  "code": "RATE_LIMITED",
  "detail": {
    "code": "RATE_LIMITED",
    "message": "Too many resend requests."
  },
  "request_id": "6c1f..."
}
```

Redis rate-limit unavailability returns:

```json
{
  "error": "Resend verification temporarily unavailable. Please try again shortly.",
  "code": "AUTH_UNAVAILABLE",
  "detail": {
    "code": "AUTH_UNAVAILABLE",
    "message": "Resend verification temporarily unavailable. Please try again shortly."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and field validation details only.

---

#### POST /login `[public]`

Authenticates a verified user with email and password, then returns an account-scoped token pair without silently choosing a workspace.

**Frontend intent**

Use this route when a user submits the sign-in form. A successful login proves the email/password pair and gives the frontend account-level credentials; workspace selection remains a separate frontend/user action after login.

**Authentication**

Public. Do not send an `Authorization` header for this route.

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `email` | string | Yes | Valid email address, max 255 chars | The backend normalizes this to lowercase for rate limiting, user lookup, and pending-registration lookup. The frontend must use the same 255-char max or a smaller max. |
| `password` | string | Yes | 8–128 chars | Password entered by the user. Never log it client-side. The same bounds are used by registration and password reset. |

```json
{
  "email": "ada@example.com",
  "password": "correct horse battery staple"
}
```

**Response**

Status: `200 OK`

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `access_token` | string | JWT access token. Login returns an account-scoped token with no workspace selected. Use `POST /refresh` with an explicit `workspace_id` when the frontend needs a workspace-scoped token. |
| `refresh_token` | string | Redis-backed, single-use refresh token. Store it securely and rotate it through `POST /refresh`. |
| `token_type` | string | Always `bearer`. |

**Backend behavior**

- The route rate-limits login attempts by client IP plus normalized email before user lookup, pending-registration lookup, or password verification.
- The backend normalizes the email to lowercase before lookup.
- If no permanent user exists, the backend checks the current pending-registration payload for that email.
- Pending-registration state is never disclosed by login: whether the password matches the pending hash or not, and whether the email is unknown entirely, the route returns the same generic `401`. An unknown email costs one full Argon2 verify against a fixed dummy hash, so login timing does not distinguish unknown emails either.
- If a permanent user exists, the backend verifies the submitted password first. A correct password for a legacy unverified account still returns the generic `401` (the pending state is not disclosed); only an inactive account returns a distinct `403 ACCOUNT_INACTIVE`.
- If the password hash needs an Argon2 parameter upgrade after a successful login, the backend rehashes the password and stores the upgraded hash before returning tokens.
- Successful login does not choose a workspace. The returned access token is account-scoped.

**Frontend behavior**

- On `200`, store the token pair and move the user into the authenticated account shell.
- Do not assume a workspace is selected after login. Prompt for workspace selection or use the workspace list flow before calling workspace-scoped routes.
- On `401`, show a generic invalid-credentials message. Do not say whether the email exists. A pending or unverified account that proves the password gets this same response — offer `POST /resend-verification` only from the registration flow, never as a login outcome.
- On `403`, branch on `code`. On login the only `403` is `ACCOUNT_INACTIVE`: show an account-disabled/support path. Show `detail.message` as display text only.
- On `429`, slow down or temporarily disable login submission for that email/client combination.
- Enforce `email <= 255` and password length `8–128` in the form before submitting. Backend validation remains authoritative.

**Status Codes**

| Code | When |
| --- | --- |
| `200 OK` | Login succeeded. The response contains an account-scoped access token, a refresh token, and `token_type`. |
| `401 Unauthorized` | The email/password pair is invalid, the account does not exist, a pending registration exists (whatever the password), or the account is a legacy unverified account. Code `INVALID_CREDENTIALS`, message `"Invalid email or password."` |
| `403 Forbidden` | The password was correct but the account is inactive. The body is a coded `403` (see [Coded 403s](./teams.md#coded-403s)): `ACCOUNT_INACTIVE` (message `"Account is inactive."`). |
| `422 Unprocessable Entity` | The JSON body is malformed, `email` is missing or invalid, `email` is longer than 255 chars, `password` is missing, `password` is shorter than 8 chars, or `password` is longer than 128 chars. |
| `429 Too Many Requests` | Login attempts are temporarily rate-limited for this client IP and email. Code `RATE_LIMITED`, message `"Too many login attempts."` |
| `503 Service Unavailable` | Redis-backed login rate limiting is unavailable, so login fails closed before user lookup or password verification. Code `AUTH_UNAVAILABLE`, message `"Login temporarily unavailable. Please try again shortly."` |

**Error Response Shape**

FastAPI validation errors use the standard validation response body:

```json
{
  "detail": [
    {
      "type": "string_too_short",
      "loc": ["body", "password"],
      "msg": "String should have at least 8 characters",
      "input": "short",
      "ctx": {"min_length": 8}
    }
  ]
}
```

Invalid credentials use a generic coded error:

```json
{
  "error": "Invalid email or password.",
  "code": "INVALID_CREDENTIALS",
  "detail": {
    "code": "INVALID_CREDENTIALS",
    "message": "Invalid email or password."
  },
  "request_id": "6c1f..."
}
```

Pending and legacy-unverified accounts get the same generic `401` as a wrong password, so no example of a pending `403` exists for login anymore:

```json
{
  "error": "Invalid email or password.",
  "code": "INVALID_CREDENTIALS",
  "detail": {
    "code": "INVALID_CREDENTIALS",
    "message": "Invalid email or password."
  },
  "request_id": "6c1f..."
}
```

Rate-limit failures use the coded error envelope:

```json
{
  "error": "Too many login attempts.",
  "code": "RATE_LIMITED",
  "detail": {
    "code": "RATE_LIMITED",
    "message": "Too many login attempts."
  },
  "request_id": "6c1f..."
}
```

Redis rate-limit unavailability returns:

```json
{
  "error": "Login temporarily unavailable. Please try again shortly.",
  "code": "AUTH_UNAVAILABLE",
  "detail": {
    "code": "AUTH_UNAVAILABLE",
    "message": "Login temporarily unavailable. Please try again shortly."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

Only the `403` carries a stable `code` on login: `ACCOUNT_INACTIVE`. Branch on `code`, not on the message. The `401`, `429` and `503` responses still have no `code`; branch on HTTP status and `detail` for those.

---

#### POST /change-password `[authenticated]`

Changes the currently authenticated account password after the caller proves the current password, then returns a fresh token pair.

**Frontend intent**

Use this route from an in-app account/security settings screen. The user must already be logged in and must enter their current password plus the new password.

**Authentication**

Requires a valid account Bearer token. Share guest sessions cannot use this route.

```http
Authorization: Bearer <access_token>
```

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `old_password` | string | Yes | 8–128 chars | Current password. Used only to prove account ownership. |
| `new_password` | string | Yes | 8–128 chars | Replacement password. Must be different from the current password. |

```json
{
  "old_password": "current correct horse battery staple",
  "new_password": "new correct horse battery staple"
}
```

**Response**

Status: `200 OK`

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `access_token` | string | Fresh JWT access token issued after the password change. |
| `refresh_token` | string | Fresh Redis-backed refresh token. Replace the old stored refresh token with this one. |
| `token_type` | string | Always `bearer`. |

**Backend behavior**

- The route rate-limits by client IP plus authenticated user id before checking the password.
- The backend loads the current user and rejects inactive, unverified, deleted, or missing accounts.
- The backend verifies `old_password` against the stored password hash.
- The backend rejects a `new_password` that verifies against the current password hash.
- On success, the backend hashes the new password, bumps the user's auth version, commits the mutation, and issues a fresh token pair.
- Bumping auth version invalidates previously issued tokens for the user.
- After the password-change commit, the backend best-effort enqueues a password-changed security email through the Notifications outbox. Failure to enqueue that notice is logged but does not roll back the password change.

**Frontend behavior**

- On `200`, replace the stored access token and refresh token with the returned pair.
- Do not keep using the old refresh token after this route succeeds.
- The user may receive a password-changed security email after success. The frontend should not wait for that email before showing the success state.
- On `401 Invalid current password.`, keep the user on the form and ask for the current password again.
- On `400 New password must be different from the current password.`, show a new-password validation error.
- Enforce password length `8–128` before submitting. Backend validation remains authoritative.

**Status Codes**

| Code | When |
| --- | --- |
| `200 OK` | Password changed and a fresh token pair was returned. |
| `400 Bad Request` | The new password is the same as the current password. Code `PASSWORD_UNCHANGED`, message `"New password must be different from the current password."` |
| `401 Unauthorized` | The Bearer token is missing/invalid, the account is inactive/missing, or `old_password` is wrong. Detail is `"User not found or inactive."` for account state failures, or `"Invalid current password."` for wrong password. |
| `403 Forbidden` | A share guest session attempted to use the route. Code `SHARE_GUEST_FORBIDDEN`, message `"Share guests cannot change passwords."` |
| `422 Unprocessable Entity` | The JSON body is malformed or either password violates the 8–128 char rule. |
| `429 Too Many Requests` | Password-change attempts are temporarily rate-limited for this user/client. Code `RATE_LIMITED`, message `"Too many password change attempts."` |
| `503 Service Unavailable` | Redis-backed rate limiting is unavailable, so the route fails closed before password verification. Code `AUTH_UNAVAILABLE`, message `"Password change temporarily unavailable. Please try again shortly."` |

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and `detail` only.

---

#### POST /change-email/request `[authenticated]`

Starts an email change by proving the current password and sending a confirmation link to the requested new email address. The user's stored email is not changed by this route.

**Frontend intent**

Use this route from account/security settings when a logged-in user asks to change their login email. After `202`, tell the user to check the new email inbox.

**Authentication**

Requires a valid account Bearer token. Share guest sessions cannot use this route.

```http
Authorization: Bearer <access_token>
```

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `current_password` | string | Yes | 8–128 chars | Proves the logged-in user owns the account. |
| `new_email` | string | Yes | Valid email address, max 255 chars | Requested new login email. The backend normalizes it to lowercase. |

```json
{
  "current_password": "correct horse battery staple",
  "new_email": "ada.new@example.com"
}
```

**Response**

Status: `202 Accepted`

```json
{
  "message": "If that email can be used, a confirmation link has been sent."
}
```

The response is intentionally generic for usable, already-used, or unchanged email addresses after password proof. The frontend must not use this response to infer whether another account owns `new_email`.

**Backend behavior**

- The route rate-limits by client IP plus authenticated user id before password verification.
- The backend verifies `current_password` before looking at whether `new_email` can be used.
- If `new_email` is already the user's current email or belongs to another user, the route returns the same generic `202` and does not send a confirmation email.
- If the email can be used, the backend stores one current pending email-change token for the user in Redis with a 1-hour TTL.
- A new request invalidates any previous pending email-change token for that user.
- Before enqueueing the confirmation email, the backend confirms the token is still current, so stale concurrent requests do not send unusable links.
- Email delivery goes through the durable notification outbox and is bounded at the enqueue boundary.

**Frontend behavior**

- On `202`, show a generic check-your-new-email message.
- Do not change the displayed account email until `POST /change-email/confirm` succeeds.
- Do not reveal whether `new_email` is already used by another account.
- Enforce `new_email <= 255` and password length `8–128` before submitting. Backend validation remains authoritative.

**Status Codes**

| Code | When |
| --- | --- |
| `202 Accepted` | Request accepted or safely ignored with a generic response. |
| `401 Unauthorized` | The Bearer token is missing/invalid, account is inactive/missing, or `current_password` is wrong. Detail is `"User not found or inactive."` for account state failures, or `"Invalid current password."` for wrong password. |
| `403 Forbidden` | A share guest session attempted to use the route. Code `SHARE_GUEST_FORBIDDEN`, message `"Share guests cannot change email."` |
| `422 Unprocessable Entity` | The JSON body is malformed, `new_email` is invalid or longer than 255 chars, or `current_password` violates the 8–128 char rule. |
| `429 Too Many Requests` | Email-change attempts are temporarily rate-limited for this user/client. Code `RATE_LIMITED`, message `"Too many email change attempts."` |
| `503 Service Unavailable` | Redis-backed rate limiting is unavailable, so the route fails closed before password verification. Code `AUTH_UNAVAILABLE`, message `"Email change temporarily unavailable. Please try again shortly."` |

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and `detail` only.

---

#### POST /change-email/confirm `[public]`

Confirms the pending email change using the single-use token sent to the requested new email address.

**Email link target (frontend route)**

The confirmation email links to `{APP_BASE_URL}/change-email/confirm?token=<token>` — Next.js route `(auth)/change-email/confirm`, mirroring `verify-email` at `{APP_BASE_URL}/verify-email?token=`. That page is a `GET` UI shell; it must extract `?token=` from the URL and `POST` it as JSON to this endpoint. The API route itself is `POST /api/v1/auth/change-email/confirm` only — there is no `GET /auth/change-email/confirm` handler.

**Frontend intent**

Use this route from the email-change confirmation screen opened by the link in the new inbox. A successful response means the account email changed and old sessions were invalidated.

**Authentication**

Public. Do not send an `Authorization` header. The email-change token in the body is the credential for this route.

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `token` | string | Yes | 1–128 chars; only `A-Z`, `a-z`, `0-9`, `_`, `-` | Email-change token from the confirmation link. Send it exactly as received. |

```json
{
  "token": "p0QZOVkB0Q7r7hA0gqk24keHshjCY0r2CcCpEQ"
}
```

**Response**

Status: `204 No Content`

No response body is returned.

**Backend behavior**

- The route rate-limits by client IP before touching email-change token state.
- The backend atomically consumes the email-change token from Redis. A successful consume deletes both the token record and the user's email-change lookup.
- The token must still be the current token for that user. Older tokens are rejected.
- The backend verifies the account is still active, verified, undeleted, and still has the original email captured when the change was requested.
- The backend checks the new email is still unused, updates `users.email`, bumps the user's auth version, and commits.
- Bumping auth version invalidates previously issued tokens. The user should log in again with the new email.

**Frontend behavior**

- The email links to `GET {APP_BASE_URL}/change-email/confirm?token=<token>` (not `POST` directly). On page load, read `?token=` and call `POST /api/v1/auth/change-email/confirm` with `{"token": "<token>"}`. No `Authorization` header.
- On `204`, show success and send the user to login.
- Do not keep using old tokens after success; the account auth version changed.
- On `400`, show an invalid/expired-link state and tell the user to restart email change from account settings.
- Enforce the token length/character rules before submitting. Backend validation remains authoritative.

**Status Codes**

| Code | When |
| --- | --- |
| `204 No Content` | Email change succeeded. The token was consumed, email was updated, and old tokens were invalidated. |
| `400 Bad Request` | The token is invalid, expired, already used, stale, or the requested email can no longer be used. Code `EMAIL_CHANGE_TOKEN_INVALID`, message `"Invalid or expired email change token."` |
| `422 Unprocessable Entity` | The JSON body is malformed or `token` violates the 1–128 URL-safe token rule. |
| `429 Too Many Requests` | Email-change confirmation attempts are temporarily rate-limited for the client IP. Code `RATE_LIMITED`, message `"Too many email change confirmation attempts."` |
| `503 Service Unavailable` | Redis-backed rate limiting is unavailable, so the route fails closed before token consumption. Code `AUTH_UNAVAILABLE`, message `"Email change temporarily unavailable. Please try again shortly."` |

**Error Response Shape**

All `400` failures from this route use the same generic coded error:

```json
{
  "error": "Invalid or expired email change token.",
  "code": "EMAIL_CHANGE_TOKEN_INVALID",
  "detail": {
    "code": "EMAIL_CHANGE_TOKEN_INVALID",
    "message": "Invalid or expired email change token."
  },
  "request_id": "6c1f..."
}
```

Rate-limit failures use the coded error envelope:

```json
{
  "error": "Too many email change confirmation attempts.",
  "code": "RATE_LIMITED",
  "detail": {
    "code": "RATE_LIMITED",
    "message": "Too many email change confirmation attempts."
  },
  "request_id": "6c1f..."
}
```

Redis rate-limit unavailability returns:

```json
{
  "error": "Email change temporarily unavailable. Please try again shortly.",
  "code": "AUTH_UNAVAILABLE",
  "detail": {
    "code": "AUTH_UNAVAILABLE",
    "message": "Email change temporarily unavailable. Please try again shortly."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and `detail` only.

---

#### POST /logout `[authenticated]`

Revokes the provided refresh token for the current session so it cannot be used to obtain new tokens.

**Frontend intent**

Use this route when the user clicks "Log out" or "Sign out" in the app. After a successful response, discard both the access token and refresh token from client storage and redirect the user to the login screen. This does not invalidate sessions on other devices — use `POST /logout/all` for that.

**Authentication**

Requires a valid account Bearer token. Share guest sessions cannot use this route.

```http
Authorization: Bearer <access_token>
```

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `refresh_token` | string | Yes | 1–4096 chars | The refresh token for the session being ended. The backend verifies this token belongs to the authenticated user. |

```json
{
  "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

**Response**

Status: `204 No Content`

No response body is returned.

**Backend behavior**

- The backend decodes the submitted refresh token and requires it to be a refresh token, not an access token.
- The backend verifies the refresh token's `sub` claim matches the authenticated user's id. A user cannot revoke another user's refresh token through this route.
- The backend requires the refresh token to carry a JTI. Tokens without a JTI are rejected.
- On success, the backend deletes the refresh token's JTI from Redis so it cannot be exchanged for new tokens via `POST /refresh`.
- The access token used to authenticate this request is not revoked server-side. It remains valid until its short-lived expiry. The client must discard it.
- This route does not bump the user's auth version. Other sessions and devices remain active.

**Frontend behavior**

- On `204`, clear the stored access token and refresh token from client storage and redirect to the login screen.
- Do not attempt to use the refresh token after this route succeeds; it has been deleted server-side.
- The access token is technically still valid until it expires, but the frontend must not keep using it after the user intends to log out.
- On `401`, the session is already invalid. Clear tokens and redirect to login.
- On `403`, the user is a share guest and cannot log out through this route. Handle gracefully — share guests do not have persistent sessions.

**Status Codes**

| Code | When |
| --- | --- |
| `204 No Content` | The refresh token was revoked. The session is ended server-side. |
| `401 Unauthorized` | The Bearer token is missing/invalid/expired, the refresh token is invalid or expired, the refresh token is not a refresh-type token, the refresh token does not belong to the authenticated user, or the refresh token has no JTI. Detail varies: `"Invalid or expired refresh token."` for decode failure, `"Invalid token type. Expected a refresh token."` for wrong token type, `"Refresh token does not belong to the authenticated user."` for ownership mismatch, or `"Refresh token is not revocable."` for missing JTI. |
| `403 Forbidden` | A share guest session attempted to use the route. Code `SHARE_GUEST_FORBIDDEN`, message `"Share guests cannot log out."` |
| `422 Unprocessable Entity` | The JSON body is malformed, `refresh_token` is missing, `refresh_token` is empty, or `refresh_token` is longer than 4096 chars. |

**Error Response Shape**

FastAPI validation errors use the standard validation response body:

```json
{
  "detail": [
    {
      "type": "string_too_long",
      "loc": ["body", "refresh_token"],
      "msg": "String should have at most 4096 characters",
      "input": "...",
      "ctx": {"max_length": 4096}
    }
  ]
}
```

Invalid or expired refresh token failures use the coded error envelope:

```json
{
  "error": "Invalid or expired refresh token.",
  "code": "REFRESH_TOKEN_INVALID",
  "detail": {
    "code": "REFRESH_TOKEN_INVALID",
    "message": "Invalid or expired refresh token."
  },
  "request_id": "6c1f..."
}
```

Wrong token type failures use the coded error envelope:

```json
{
  "error": "Invalid token type. Expected a refresh token.",
  "code": "TOKEN_TYPE_INVALID",
  "detail": {
    "code": "TOKEN_TYPE_INVALID",
    "message": "Invalid token type. Expected a refresh token."
  },
  "request_id": "6c1f..."
}
```

Ownership mismatch failures use the coded error envelope:

```json
{
  "error": "Refresh token does not belong to the authenticated user.",
  "code": "REFRESH_TOKEN_OWNER_MISMATCH",
  "detail": {
    "code": "REFRESH_TOKEN_OWNER_MISMATCH",
    "message": "Refresh token does not belong to the authenticated user."
  },
  "request_id": "6c1f..."
}
```

Missing JTI failures use the coded error envelope:

```json
{
  "error": "Refresh token is not revocable.",
  "code": "REFRESH_TOKEN_NOT_REVOCABLE",
  "detail": {
    "code": "REFRESH_TOKEN_NOT_REVOCABLE",
    "message": "Refresh token is not revocable."
  },
  "request_id": "6c1f..."
}
```

Share guest failures use the coded error envelope:

```json
{
  "error": "Share guests cannot log out.",
  "code": "SHARE_GUEST_FORBIDDEN",
  "detail": {
    "code": "SHARE_GUEST_FORBIDDEN",
    "message": "Share guests cannot log out."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and `detail` only.

---

#### POST /logout/all `[authenticated]`

Invalidates all sessions for the authenticated user across all devices by bumping the user's auth version so every previously issued access and refresh token stops validating.

**Frontend intent**

Use this route from an account/security settings screen when the user wants to sign out everywhere — for example, after a compromised password, a stolen device, or as a precaution. After a successful response, discard local tokens and redirect to login. Every other device or browser session for this user will fail on its next token validation or refresh attempt.

**Authentication**

Requires a valid account Bearer token. Share guest sessions cannot use this route.

```http
Authorization: Bearer <access_token>
```

**Request**

No request body is required. Send an empty JSON object or omit the body entirely.

**Response**

Status: `204 No Content`

No response body is returned.

**Backend behavior**

- The backend bumps the user's `auth_version` in the database and commits.
- All previously issued access tokens for this user are invalidated because `_validate_jwt_state` checks `user_auth_version` in the JWT against the current database value.
- All previously issued refresh tokens for this user are invalidated because `POST /refresh` checks `user_auth_version` in the refresh token against the current database value.
- The user must re-authenticate on every device and session to obtain new tokens.
- This route does not delete individual refresh token JTIs from Redis. They become unusable because the auth-version check rejects them before the JTI lookup.

**Frontend behavior**

- On `204`, clear the stored access token and refresh token from client storage and redirect to the login screen.
- Every other active session for this user will receive `401` on its next API call or token refresh. The frontend on those devices should handle `401` by clearing tokens and redirecting to login.
- On `401`, the session is already invalid. Clear tokens and redirect to login.
- On `403`, the user is a share guest and cannot log out through this route.

**Status Codes**

| Code | When |
| --- | --- |
| `204 No Content` | All sessions were invalidated. The user's auth version was bumped and all previously issued tokens are now rejected. |
| `401 Unauthorized` | The Bearer token is missing, invalid, or expired. |
| `403 Forbidden` | A share guest session attempted to use the route. Code `SHARE_GUEST_FORBIDDEN`, message `"Share guests cannot log out."` |

**Error Response Shape**

Share guest failures use the coded error envelope:

```json
{
  "error": "Share guests cannot log out.",
  "code": "SHARE_GUEST_FORBIDDEN",
  "detail": {
    "code": "SHARE_GUEST_FORBIDDEN",
    "message": "Share guests cannot log out."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and `detail` only.

---

#### POST /refresh `[public]`

Rotates a single-use refresh token into a new access token and refresh token, optionally binding the new access token to an explicitly requested workspace.

**Frontend intent**

Use this route when the current access token is expired or about to expire. Send the latest refresh token exactly once; if the frontend wants to enter a workspace, include that workspace id explicitly instead of expecting the backend to choose one.

**Authentication**

Public. Do not send an `Authorization` header for this route. The refresh token in the body is the credential for this route.

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `refresh_token` | string | Yes | 1–4096 chars | Redis-backed JWT refresh token returned by `POST /login`, `POST /verify-email`, or a previous `POST /refresh`. It is single-use. |
| `workspace_id` | UUID string or `null` | No | Valid UUID when present | If omitted or `null`, the returned access token is account-scoped. If provided, the backend only returns a workspace-scoped token when the user is a member of that active workspace. |

Account-scoped refresh:

```json
{
  "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
}
```

Workspace-scoped refresh:

```json
{
  "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "workspace_id": "550e8400-e29b-41d4-a716-446655440000"
}
```

**Response**

Status: `200 OK`

```json
{
  "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "refresh_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
  "token_type": "bearer"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `access_token` | string | JWT access token. It is account-scoped when `workspace_id` was omitted; it is workspace-scoped only when the requested workspace was authorized. |
| `refresh_token` | string | New Redis-backed, single-use refresh token. Replace the old refresh token with this value immediately. |
| `token_type` | string | Always `bearer`. |

**Backend behavior**

- The backend decodes the submitted token and requires it to be a refresh token, not an access token.
- The backend verifies the token user still exists, is active, is verified, is not deleted, and has the same user auth version carried by the refresh token.
- If `workspace_id` is omitted, the backend does not choose a workspace. The returned access token is account-scoped.
- If `workspace_id` is provided, the backend treats it as an authorization claim. It joins workspace membership to the workspace record, requires the workspace to be active, and fails closed if the user is not a member.
- The submitted refresh token is rotated atomically in Redis. The backend writes the replacement refresh-token JTI and deletes the old JTI in one Redis script.
- Refresh-token replay, revoked refresh tokens, or missing Redis JTI state return `401` and bump the user's auth version so previously issued tokens stop validating.
- The route returns the new token pair only after refresh-token rotation succeeds.

**Frontend behavior**

- On `200`, replace both stored tokens with the returned `access_token` and `refresh_token`.
- Never reuse the old refresh token after a successful response. It has been consumed.
- If multiple browser tabs may refresh at the same time, coordinate refresh calls so only one request uses a given refresh token. A replay can revoke the user's token family.
- Do not send `workspace_id` unless the user intentionally selected that workspace.
- If the frontend receives `403 Not a member of the requested workspace.`, clear the attempted workspace selection and ask the user to choose an available workspace again.
- On `401`, treat the session as no longer refreshable and send the user back to login.

**Status Codes**

| Code | When |
| --- | --- |
| `200 OK` | Refresh succeeded. The response contains a new access token and a new single-use refresh token. |
| `400 Bad Request` | The submitted JWT is validly signed but is not a refresh token. Code `TOKEN_TYPE_INVALID`, message `"Invalid token type."` |
| `401 Unauthorized` | The token is expired, malformed, invalid, replayed, revoked, missing from Redis, tied to an inactive/unverified/deleted user, or carries a stale user auth version. Detail varies: `"User not found or inactive."` for account state failures, `"Refresh token has been revoked."` for auth-version mismatch, `"Refresh token has already been used or revoked."` for Redis JTI replay/missing, `"Token has expired."` for expired JWT, or `"Invalid token."` for malformed JWT. |
| `403 Forbidden` | `workspace_id` was provided but the user is not a member of that active workspace. Code `INSUFFICIENT_ROLE`, message `"Not a member of the requested workspace."` |
| `422 Unprocessable Entity` | The JSON body is malformed, `refresh_token` is missing, `refresh_token` is empty, `refresh_token` is longer than 4096 chars, or `workspace_id` is not a valid UUID. |

**Error Response Shape**

FastAPI validation errors use the standard validation response body:

```json
{
  "detail": [
    {
      "type": "string_too_long",
      "loc": ["body", "refresh_token"],
      "msg": "String should have at most 4096 characters",
      "input": "...",
      "ctx": {"max_length": 4096}
    }
  ]
}
```

Invalid token type uses the coded error envelope:

```json
{
  "error": "Invalid token type.",
  "code": "TOKEN_TYPE_INVALID",
  "detail": {
    "code": "TOKEN_TYPE_INVALID",
    "message": "Invalid token type."
  },
  "request_id": "6c1f..."
}
```

Account state failures use the coded error envelope:

```json
{
  "error": "User not found or inactive.",
  "code": "USER_INACTIVE",
  "detail": {
    "code": "USER_INACTIVE",
    "message": "User not found or inactive."
  },
  "request_id": "6c1f..."
}
```

Auth-version mismatch (password changed or account-level revocation) uses the coded error envelope:

```json
{
  "error": "Refresh token has been revoked.",
  "code": "TOKEN_REVOKED",
  "detail": {
    "code": "TOKEN_REVOKED",
    "message": "Refresh token has been revoked."
  },
  "request_id": "6c1f..."
}
```

Replay or missing Redis JTI (token reuse or concurrent rotation) uses the coded error envelope:

```json
{
  "error": "Refresh token has already been used or revoked.",
  "code": "REFRESH_TOKEN_REUSED",
  "detail": {
    "code": "REFRESH_TOKEN_REUSED",
    "message": "Refresh token has already been used or revoked."
  },
  "request_id": "6c1f..."
}
```

Unauthorized workspace requests use the coded error envelope:

```json
{
  "error": "Not a member of the requested workspace.",
  "code": "INSUFFICIENT_ROLE",
  "detail": {
    "code": "INSUFFICIENT_ROLE",
    "message": "Not a member of the requested workspace.",
    "required_role": "viewer",
    "current_role": null,
    "allowed_roles": ["owner", "admin", "editor", "viewer"]
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and `detail` only.

---

#### POST /forgot-password `[public]`

Starts password recovery for an email address while keeping the response generic so the frontend cannot infer whether the account exists.

**Frontend intent**

Use this route when a user submits the “forgot password” form. A successful response only means the request was accepted; it does not prove that an account exists or that an email was sent.

**Authentication**

Public. Do not send an `Authorization` header for this route.

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `email` | string | Yes | Valid email address, max 255 chars | The backend normalizes this to lowercase for rate limiting and user lookup. The frontend must use the same 255-char max or a smaller max. |

```json
{
  "email": "ada@example.com"
}
```

**Response**

Status: `204 No Content`

No response body is returned.

**Backend behavior**

- The route rate-limits by client IP plus normalized email before user lookup.
- If the email is unknown, inactive, or otherwise not returned by the user lookup, the backend returns `204` without creating a reset token.
- If the email belongs to an active user, the backend creates one new URL-safe reset token.
- The backend stores exactly one current reset token per user in Redis with a 1-hour TTL. Creating a new reset token invalidates the previous reset token for that user.
- Before enqueueing the reset email, the backend confirms the token is still current. If a newer reset request replaced it first, the stale email is skipped.
- Password-reset email enqueue writes a durable notification outbox row through the notification domain.
- If reset-token storage, current-token checking, or reset-email enqueue fails after the user lookup, the backend logs the failure and still returns `204` to avoid leaking registered-account state.

**Frontend behavior**

- On `204`, show a generic message such as “If an account exists, password reset instructions have been sent.”
- Do not reveal whether the email exists.
- Do not navigate the user into the app or change authentication state.
- Start a cooldown before allowing another password-reset request for the same email.
- Tell the user to use the newest password-reset email if they request multiple resets; older reset links may have been invalidated.
- Enforce `email <= 255` in the form before submitting. Backend validation remains authoritative.

**Status Codes**

| Code | When |
| --- | --- |
| `204 No Content` | The request was accepted. This is returned for unknown emails, known emails, token-storage failures after user lookup, stale-token skips, and non-critical email enqueue failures. |
| `422 Unprocessable Entity` | The JSON body is malformed, `email` is missing, `email` is not a valid email address, or `email` is longer than 255 chars. |
| `429 Too Many Requests` | Password reset attempts are temporarily rate-limited for this client IP and email. Code `RATE_LIMITED`, message `"Too many password reset requests."` |
| `503 Service Unavailable` | Redis-backed password-reset rate limiting is unavailable, so the route fails closed before user lookup. Code `AUTH_UNAVAILABLE`, message `"Password reset temporarily unavailable. Please try again shortly."` |

**Error Response Shape**

FastAPI validation errors use the standard validation response body:

```json
{
  "detail": [
    {
      "type": "value_error",
      "loc": ["body", "email"],
      "msg": "value is not a valid email address",
      "input": "not-an-email"
    }
  ]
}
```

Rate-limit failures use the coded error envelope:

```json
{
  "error": "Too many password reset requests.",
  "code": "RATE_LIMITED",
  "detail": {
    "code": "RATE_LIMITED",
    "message": "Too many password reset requests."
  },
  "request_id": "6c1f..."
}
```

Redis rate-limit unavailability returns:

```json
{
  "error": "Password reset temporarily unavailable. Please try again shortly.",
  "code": "AUTH_UNAVAILABLE",
  "detail": {
    "code": "AUTH_UNAVAILABLE",
    "message": "Password reset temporarily unavailable. Please try again shortly."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and field validation details only.

---

#### POST /reset-password `[public]`

Completes password recovery by consuming the single-use reset token from the reset email, setting the new password, and invalidating existing user tokens.

**Frontend intent**

Use this route only from the reset-password screen opened by the email link. A successful response means the password changed; it does not log the user in, and the frontend should send the user back to login with the new password.

**Authentication**

Public. Do not send an `Authorization` header for this route. The reset token in the body is the proof for this route.

**Request**

Body: `application/json`

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `token` | string | Yes | 1–128 chars; only `A-Z`, `a-z`, `0-9`, `_`, `-` | Password-reset token from the email link. Send it exactly as received, with no added whitespace. |
| `new_password` | string | Yes | 8–128 chars | New account password. Never log it client-side. |

```json
{
  "token": "p0QZOVkB0Q7r7hA0gqk24keHshjCY0r2CcCpEQ",
  "new_password": "new correct horse battery staple"
}
```

**Response**

Status: `204 No Content`

No response body is returned.

**Backend behavior**

- The route rate-limits by client IP before touching reset-token state.
- The reset token must be the current token for the user. If a newer `POST /forgot-password` request created a newer reset token, the older token is rejected.
- The backend atomically consumes the reset token from Redis before changing the password. A successful consume deletes both the token record and the user's reset-token lookup, so the token cannot be replayed.
- After token consumption, the backend loads the active user, hashes `new_password`, bumps the user's auth version, and commits the password change.
- Bumping auth version invalidates previously issued access tokens and refresh-token validation for that user.
- This route does not return tokens. The user must log in again after a successful reset.

**Frontend behavior**

- On `204`, show a success state and send the user to login.
- Do not try to authenticate the user automatically; call `POST /login` after the user enters the new password.
- Do not reuse the reset token after `204`; it has been consumed.
- If the user submits an older reset email after requesting a newer one, expect `400` and ask them to use the newest email or start password reset again.
- Enforce `token` length/character rules and `new_password` length `8–128` before submitting. Backend validation remains authoritative.

**Status Codes**

| Code | When |
| --- | --- |
| `204 No Content` | Password reset succeeded. The token was consumed, the password was changed, and existing user tokens were invalidated by auth-version bump. |
| `400 Bad Request` | The reset token is invalid, expired, already used, or no longer current because a newer reset token exists. Code `RESET_TOKEN_INVALID`, message `"Invalid or expired reset token."` |
| `404 Not Found` | The token was validly consumed, but the active user no longer exists by the time password mutation is attempted. Code `USER_NOT_FOUND`, message `"User not found."` The frontend should treat this as a failed reset and direct the user to support or restart recovery. |
| `422 Unprocessable Entity` | The JSON body is malformed, `token` is missing, `token` violates the 1–128 URL-safe token rule, `new_password` is missing, or `new_password` is shorter than 8 chars or longer than 128 chars. |
| `429 Too Many Requests` | Reset confirmation attempts are temporarily rate-limited for the client IP. Code `RATE_LIMITED`, message `"Too many password reset attempts."` |
| `503 Service Unavailable` | Redis-backed reset confirmation rate limiting is unavailable, so the route fails closed before token consumption. Code `AUTH_UNAVAILABLE`, message `"Password reset temporarily unavailable. Please try again shortly."` |

**Error Response Shape**

FastAPI validation errors use the standard validation response body:

```json
{
  "detail": [
    {
      "type": "string_pattern_mismatch",
      "loc": ["body", "token"],
      "msg": "String should match pattern '^[A-Za-z0-9_-]+$'",
      "input": "bad.token",
      "ctx": {"pattern": "^[A-Za-z0-9_-]+$"}
    }
  ]
}
```

Invalid, expired, used, or stale reset tokens use the coded error envelope:

```json
{
  "error": "Invalid or expired reset token.",
  "code": "RESET_TOKEN_INVALID",
  "detail": {
    "code": "RESET_TOKEN_INVALID",
    "message": "Invalid or expired reset token."
  },
  "request_id": "6c1f..."
}
```

Rate-limit failures use the coded error envelope:

```json
{
  "error": "Too many password reset attempts.",
  "code": "RATE_LIMITED",
  "detail": {
    "code": "RATE_LIMITED",
    "message": "Too many password reset attempts."
  },
  "request_id": "6c1f..."
}
```

Redis rate-limit unavailability returns:

```json
{
  "error": "Password reset temporarily unavailable. Please try again shortly.",
  "code": "AUTH_UNAVAILABLE",
  "detail": {
    "code": "AUTH_UNAVAILABLE",
    "message": "Password reset temporarily unavailable. Please try again shortly."
  },
  "request_id": "6c1f..."
}
```

**Error Codes**

This route does not return a stable application-level `code` field yet. The frontend must branch on HTTP status and `detail` only.

---

### Changelog

| Date   | Type | Breaking | Summary |
| ------ | ---- | -------- | ------- |
| 2026-12-16 | Contract | No | `POST /login` no longer discloses pending/unverified state: a correct password for a pending registration or a legacy unverified account now returns the generic `401 INVALID_CREDENTIALS`, not `403 ACCOUNT_PENDING_VERIFICATION` / `ACCOUNT_NOT_VERIFIED`. An unknown email costs one full argon2 verify against a fixed dummy hash, so login timing no longer distinguishes unknown emails. `POST /logout/all` now also invalidates API keys (each key records the auth versions in force when minted; verification refuses a key whose recorded versions no longer match). New `DELETE /me/api-keys` revokes all of the caller's API keys without ending other sessions (see users.md). |
| 2026-12-04 | Docs | No | The error examples, per-route status tables and the Error Codes intro showed a plain-string `detail`. They now show the coded envelope each refusal returns. |
| 2026-12-04 | Contract | No | Every `401`, and every `400`, `404`, `409`, `500` and `503` the auth module raises, carries a code from one closed set (`AuthErrorCode`), such as `INVALID_CREDENTIALS`, `TOKEN_EXPIRED` or `REFRESH_TOKEN_REUSED`. The `error` text and the `WWW-Authenticate` header are unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Failures that could tell accounts apart share one code, so a wrong email and a wrong password are both `INVALID_CREDENTIALS`. |
| 2026-11-22 | Contract | No | Every `403` now carries a `code`: `ACCOUNT_INACTIVE`, `ACCOUNT_PENDING_VERIFICATION` and `ACCOUNT_NOT_VERIFIED` on login (an unverified account's API key also gets `ACCOUNT_NOT_VERIFIED` on any route), `SHARE_GUEST_FORBIDDEN` on change-password, change-email and logout, and `INSUFFICIENT_ROLE` when `POST /refresh` names a workspace the caller is not a member of. Messages are unchanged in `error` and `detail.message`. See [Coded 403s](./teams.md#coded-403s). |
| 2026-06-29 | Added | No | Added `POST /logout` for single-session logout (revokes one refresh token) and `POST /logout/all` for global logout (bumps auth version to invalidate all tokens across all devices). Both routes are authenticated, reject share guest sessions, and return `204 No Content`. |
| 2026-06-29 | Fixed | No | Added exact `detail` strings to all status code tables across all routes. Added missing `"Account already exists and is verified."` 400 case to `POST /verify-email`. Added missing legacy unverified `"Account is not verified. Please check your email."` 403 detail to `POST /login`. Fixed `POST /refresh` to distinguish `"Refresh token has been revoked."` (auth-version mismatch) from `"Refresh token has already been used or revoked."` (Redis JTI replay). Added missing `"User not found or inactive."` 401 detail to `POST /refresh`. Added share-guest 403 detail strings to `POST /change-password` and `POST /change-email/request`. Added error response shapes to `POST /verify-email` and `POST /change-email/confirm`. |
| 2026-06-03 | Updated | No | Defined interactive access tokens as distinct from API keys and share-link sessions for destructive account-route authorization. |
| 2026-06-01 | Updated | No | Documented Auth headers, shared error shapes, expanded overview, and password-changed security email behavior. |
| 2026-06-01 | Added | No | Added and documented authenticated password change plus two-step email change request/confirmation contracts. |
| 2026-06-01 | Added | No | Documented `POST /reset-password` token/password limits, public rate-limit behavior, single-use token consumption, auth-version invalidation, frontend post-reset behavior, and error shapes. |
| 2026-05-31 | Added | No | Documented `POST /forgot-password` generic `204` recovery contract, email limits, rate-limit errors, one-current-token behavior, stale-email prevention, and account-enumeration safeguards. |
| 2026-05-31 | Added | No | Documented `POST /refresh` request token bounds, account-scoped versus workspace-scoped refresh behavior, atomic single-use rotation, replay handling, and frontend token replacement rules. |
| 2026-05-31 | Added | No | Documented `POST /login` request limits, account-scoped token response, credential-attempt rate limits, pending-verification disclosure rule, and frontend login behavior. |
| 2026-05-31 | Added | No | Documented `POST /resend-verification` generic response contract, email limits, rate limits, pending-token reuse behavior, stale-email prevention, and frontend resend rules. |
| 2026-05-31 | Added | No | Documented `POST /verify-email` request token limits, response token contract, state transition behavior, frontend behavior, and public rate-limit errors. |
| 2026-05-31 | Added | No | Documented `POST /register` request, response, validation limits, side effects, and frontend behavior. |
| 2026-11-19 | Contract | No | Registration and message-only routes declare response schemas. Wire shapes unchanged. |
