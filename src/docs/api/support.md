# Support API Documentation

## Overview

The Support domain is how Calyphant staff get help-desk access to a workspace, and how workspace owners stay in control of it. Access is never taken, only granted: support files a request, a one-time code is emailed to the workspace's owners and admins, and support opens a time-boxed session by entering that code.

A support session is deliberately blind to customer data. It never reads table rows, schema structure (schema, table, column or index names), migration labels or SQL, query text, database error text, or member emails, and it never decrypts a connection URL or opens a connection to a customer database. These guarantees hold for every application path; they do not cover infrastructure-level access, which is outside this API.

The domain also covers **account recovery**: fixing an account for its owner after their identity is verified. It is a separate tool from workspace support. Recovery touches the account (sessions, password reset, email address) and never a workspace or its database.

### Base URL

```txt
/api/v1
```

### Authentication

| Audience | Routes | Credential |
| --- | --- | --- |
| Support staff, requesting and opening access | `/api/v1/support/access-requests*` | Access token of a signed-in superadmin. API keys and impersonation tokens are refused. |
| Support staff, working inside a session | `/api/v1/support/session*` | Support session token only. Ordinary access tokens are refused. |
| Workspace owners and admins | `/api/v1/workspaces/{workspace_id}/support-access*` | Workspace-scoped access token with the `owner` or `admin` role. |
| Support staff, account recovery | `/api/v1/support/account-recovery/cases*` | Access token of a signed-in superadmin. API keys, impersonation tokens and support session tokens are refused. |
| Account owner, from an email link | `/api/v1/support/account-recovery/email-changes/*` | None. A single-use token from the email sent to the old address. Rate limited. |

A support session token is a JWT of `type: "support"`. Every other route in the API accepts only `access` tokens, so a support token is refused everywhere outside `/support/session` with `401`, including on routes added later. Each request re-reads the grant from the database, so revoking a grant stops the token at once even though the JWT has not expired.

### Error Codes

Errors on these routes use `detail: { "code": "...", "message": "..." }`.

| Code | HTTP | When |
| --- | --- | --- |
| `WORKSPACE_NOT_FOUND` | 404 | The workspace does not exist or is inactive. |
| `TOO_MANY_REQUESTS` | 429 | More than 5 access requests for the workspace in an hour. |
| `LIMITER_UNAVAILABLE` | 503 | The rate limiter could not be reached, so the request is refused. |
| `NO_APPROVER` | 409 | The workspace has no active owner or admin who could receive the code. |
| `GRANT_ALREADY_ACTIVE` | 409 | A support session is already live for the workspace. |
| `GRANT_NOT_FOUND` | 404 | The request does not exist, or belongs to someone else. |
| `GRANT_NOT_PENDING` | 409 | The request already used its code, was denied, or was revoked. |
| `CODE_INVALID` | 403 | The code is wrong. |
| `CODE_EXPIRED` | 410 | The code is older than 15 minutes. |
| `TOO_MANY_ATTEMPTS` | 429 | Five wrong codes were entered. The request is closed. |
| `CONNECTION_NOT_FOUND` | 404 | The connection is not in the session's workspace. |
| `LEASE_IN_USE` | 409 | The apply lease is being renewed, or its state is unknown. |
| `IMPORT_IN_PROGRESS` | 409 | Every import slot belongs to a session that is still active. |
| `STORE_UNAVAILABLE` | 503 | The lease store could not be read or the change could not be confirmed. |
| `USER_NOT_FOUND` | 404 | The account does not exist or was deleted. |
| `CANNOT_RECOVER_SUPERADMIN` | 403 | The account is a superadmin. These are never recovered through support. |
| `SELF_RECOVERY` | 403 | A case cannot be opened on your own account. |
| `CASE_NOT_FOUND` | 404 | The recovery case does not exist. |
| `CASE_CLOSED` | 409 | The case is closed. |
| `VERIFICATION_REQUIRED` | 409 | No identity verification is recorded for the case. |
| `VERIFICATION_EXPIRED` | 409 | The recorded verification is older than 24 hours. |
| `ALREADY_VERIFIED` | 409 | A recent verification is already recorded. |
| `EMAIL_NOT_VERIFIED` | 409 | The account's email was never verified, so no reset link is sent to it. |
| `EMAIL_UNCHANGED` | 409 | The proposed email is the current one. |
| `EMAIL_IN_USE` | 409 | The proposed email belongs to another account. |
| `CHANGE_IN_PROGRESS` | 409 | The account already has an email change awaiting approval or in its hold. |
| `CHANGE_NOT_FOUND` | 404 | The email change does not exist in this case. |
| `CHANGE_NOT_AWAITING` | 409 | The change is not waiting for approval. |
| `SELF_APPROVAL` | 403 | The superadmin who proposed the change cannot approve it. |
| `NOTICE_UNAVAILABLE` | 503 | The owner could not be notified, so the change is not approved. |
| `RESET_UNAVAILABLE` | 503 | The reset link could not be sent. |
| `INVALID_TOKEN` | 400 | An email link is wrong, expired or already used. |
| `SUPPORT_SESSION_ENDED` | 401 | The grant expired, was revoked, or the support account is no longer an active superadmin. |

### What the workspace sees

| When | Where the workspace is told |
| --- | --- |
| Support asks for access | An email with the code and the ticket, to every owner and admin. Audit entry `support.access_requested`. |
| Support opens a session | An email saying the session started and when it ends. Audit entry `support.access_granted`. |
| Support runs an action | Audit entry `support.action` (or `support.action_refused`) with the ticket, the grant and the connection id. |
| The session ends, by support, by the workspace, or by time running out | An email listing every action taken, or saying none were. Audit entry `support.session_ended` or `support.access_revoked`. |

Every audit entry carries `actor: "Calyphant support"`, the ticket and the support admin's user id, and appears in the workspace audit log (`GET /api/v1/audit`), which owners and admins can read. The end email is sent once per session. If it cannot be queued, a sweep (`notify-ended-support-sessions`, every five minutes) sends it later, which also covers sessions that simply ran out of time. A failed email never fails the request that caused it.

### The emails

Six emails are sent. All are mandatory security notices, so none has an unsubscribe link, and each says in its footer why the recipient got it.

| Email | To | Action it asks for |
| --- | --- | --- |
| Support access request | Workspace owners and admins | Share the one-time code with support, or do nothing. |
| Support session started | Workspace owners and admins | None. Says when it ends. |
| Support session ended | Workspace owners and admins | None. Lists what support did. |
| Account email about to change | The account's old address | Cancel (prominent) or apply now (quieter). |
| Account email changed | Old and new address | None. |

Subjects for workspace notices end with the ticket, for example `(T-1001)`. The access code is shown large and as one unbroken run of digits, so it can be selected and pasted. Addresses are masked, and workspace names and tickets are HTML-escaped. Only the two account-recovery buttons link to the console, at the paths in the table under Account recovery. The other emails contain no links to console pages.

### Grant lifecycle

| Status | Meaning |
| --- | --- |
| `pending` | Code emailed, not yet entered. Valid for 15 minutes. |
| `active` | Code accepted. Valid for 60 minutes from approval. |
| `revoked` | Ended early by an owner, an admin, or support. Final. |
| `denied` | Code expired, was exhausted, or the request was superseded. Final. |
| `expired` | Reported when a `pending` or `active` grant has run out of time. Derived, never stored. |

A grant cannot be renewed or reopened. Another session needs a new request and a new code. Only one request is answerable per workspace at a time: filing a new one closes any unanswered earlier request.

---

## POST /api/v1/support/access-requests

Ask a workspace for support access.

### Frontend intent

Support tooling calls this when working a ticket that needs workspace access. The workspace's owners and admins receive an email with a one-time code and the ticket reference. Support asks the workspace contact for that code, then calls the verify route.

### Authentication

Bearer access token, superadmin only.

### Request

```json
{
  "workspace_id": "uuid",
  "ticket": "T-1001",
  "reason": "Customer cannot apply migrations"
}
```

| Field | Type | Rules |
| --- | --- | --- |
| `workspace_id` | UUID | The workspace to access. |
| `ticket` | string | 3 to 64 characters of letters, digits, `.`, `_`, `#`, `-`. Shown in the email and the audit log. |
| `reason` | string | 10 to 1000 characters. Stored with the grant. |

### Response

Status: `202`

```json
{
  "grant_id": "uuid",
  "status": "pending",
  "code_expires_at": "2026-11-20T10:15:00Z",
  "recipient_count": 2,
  "notified": [
    { "role": "owner", "email_masked": "o***@a***.com" },
    { "role": "admin", "email_masked": "a***@a***.com" }
  ]
}
```

`notified` lists who was emailed by role and masked address, so support can tell the workspace contact which inbox to check. Full addresses and the code are never returned. This is the only support response that carries masked addresses; the session views carry no email at all.

### Backend behavior

- The code is 8 random digits, valid for 15 minutes, and stored only as a keyed hash bound to the grant, workspace, support admin and ticket.
- Recipients are the workspace's active members with the `owner` or `admin` role. A workspace with one person emails that one owner. If nobody can receive it, the request fails with `409 NO_APPROVER`; there is no override. The message says why (the workspace has no owner, or its owner's account is inactive, and it has no active admin) and what fixes it: restore an owner through the admin workspace detail and transfer, then ask again. It never names anyone.
- The email is written to the notification outbox in the same transaction as the grant, so a rolled-back request never sends a code. The outbox row holds the email body, so the code sits there until the normal outbox pruning removes sent rows (7 days). The code is single use and expires after 15 minutes, and no support route can read the outbox.
- A workspace can receive at most 5 access requests per hour, because each one emails every owner and admin. The limiter fails closed.
- Audit: `support.access_requested`.

### Frontend behavior

- Show the ticket and the expiry. Do not show or log the code; support never sees it until the workspace contact reads it out.

### Status Codes

| Status | Meaning |
| --- | --- |
| `202` | Request filed and code emailed. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `WORKSPACE_NOT_FOUND`. |
| `409` | `NO_APPROVER` or `GRANT_ALREADY_ACTIVE`. |
| `422` | Invalid body. |
| `429` | More than 5 requests for this workspace in an hour. |
| `503` | The rate limiter is temporarily unavailable. |

---

## GET /api/v1/support/access-requests

List your own support access requests.

### Frontend intent

Staff who lose the request id, for example a closed tab, find it here instead of filing a new request and emailing the owners again.

### Authentication

Bearer access token, superadmin only.

### Request

Query parameters, all optional: `workspace_id`, `limit` (1 to 100, default 50), `offset` (default 0).

### Response

Status: `200`

```json
{
  "requests": [
    {
      "grant_id": "uuid",
      "workspace_id": "uuid",
      "ticket": "T-1001",
      "status": "pending",
      "approved_at": null,
      "expires_at": null,
      "revoked_at": null,
      "reason": "Customer cannot apply migrations",
      "created_at": "2026-11-20T10:00:00Z",
      "code_expires_at": "2026-11-20T10:15:00Z",
      "attempts_remaining": 5
    }
  ],
  "limit": 50,
  "offset": 0
}
```

### Backend behavior

- Only requests you filed are listed. Other staff's requests are never shown.
- The code and its hash are never returned. `attempts_remaining` is `null` once the request is no longer awaiting a code.
- The workspace name is not returned.

### Frontend behavior

- Offer "enter code" for `pending` entries whose `code_expires_at` is in the future.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | List returned. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `422` | Invalid query parameter. |

---

## GET /api/v1/support/access-requests/{grant_id}

Read one of your own support access requests.

### Frontend intent

Reload a request page from its id, as the console keeps it in the URL, to see its status, expiry and remaining attempts.

### Authentication

Bearer access token, superadmin only.

### Request

Path parameter: `grant_id`.

### Response

Status: `200`

The same object as one entry of the list above.

```json
{
  "grant_id": "uuid",
  "workspace_id": "uuid",
  "ticket": "T-1001",
  "status": "active",
  "approved_at": "2026-11-20T10:05:00Z",
  "expires_at": "2026-11-20T11:05:00Z",
  "revoked_at": null,
  "reason": "Customer cannot apply migrations",
  "created_at": "2026-11-20T10:00:00Z",
  "code_expires_at": "2026-11-20T10:15:00Z",
  "attempts_remaining": null
}
```

### Backend behavior

- Someone else's request is indistinguishable from a missing one: both return `404 GRANT_NOT_FOUND`.
- The session token is never returned again. If it was lost, file a new request.

### Frontend behavior

- A `404` on a stored id means the id is wrong or was never yours. Send the user back to the list.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Request returned. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `GRANT_NOT_FOUND`. |

---

## POST /api/v1/support/access-requests/{grant_id}/verify

Enter the emailed code to open a support session.

### Frontend intent

Called once support has the code from the workspace contact. On success it returns the support session token, shown exactly once.

### Authentication

Bearer access token, superadmin only. The request must belong to the caller; someone else's request returns `404`.

### Request

Path parameters:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `grant_id` | UUID | Yes | The support access request to verify. |

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `code` | string | Yes | Exactly 8 digits. |

```json
{ "code": "12345678" }
```

### Response

Status: `200`

```json
{
  "grant_id": "uuid",
  "workspace_id": "uuid",
  "ticket": "T-1001",
  "status": "active",
  "approved_at": "2026-11-20T10:05:00Z",
  "expires_at": "2026-11-20T11:05:00Z",
  "revoked_at": null,
  "access_token": "eyJ...",
  "token_type": "bearer"
}
```

### Backend behavior

- The code works once. Accepting it clears the stored hash and sets the session to end 60 minutes later.
- A wrong code counts against five attempts. The count is committed before the error is returned, so a retry cannot refund it. The fifth wrong code closes the request with `TOO_MANY_ATTEMPTS`, and the right code no longer works.
- An expired code closes the request with `CODE_EXPIRED`.
- The token is a JWT of `type: "support"`, expires with the grant, and is valid only for `/api/v1/support/session*`.
- The workspace's owners and admins are emailed that a session started. A failure to queue that email does not fail this request.
- Audit: `support.access_granted`, or `support.code_rejected` with the reason. Both are recorded against the workspace.

### Frontend behavior

- Keep the token in memory only. It cannot be fetched again: lose it and file a new request.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Session opened. |
| `401` | Authentication required. |
| `403` | Not a superadmin, or `CODE_INVALID`. |
| `404` | `GRANT_NOT_FOUND`. |
| `409` | `GRANT_NOT_PENDING`. |
| `410` | `CODE_EXPIRED`. |
| `429` | `TOO_MANY_ATTEMPTS`. |
| `422` | Code is not 8 digits. |

---

## GET /api/v1/support/session

Describe the current support session.

### Frontend intent

Support tooling polls this to show the countdown and to detect that the owner revoked access.

### Authentication

Support session token only. Any other token returns `401`.

### Request

No parameters and no body.

### Response

Status: `200`

```json
{
  "grant_id": "uuid",
  "workspace_id": "uuid",
  "ticket": "T-1001",
  "expires_at": "2026-11-20T11:05:00Z",
  "seconds_remaining": 3120
}
```

### Backend behavior

- The grant is read from the database on every call. A revoked, expired or missing grant returns `401 SUPPORT_SESSION_ENDED`, as does a support account that is no longer an active superadmin.
- The workspace name is not returned.

### Frontend behavior

- On `401 SUPPORT_SESSION_ENDED`, drop the token and return to the request screen.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Session is live. |
| `401` | Missing or invalid token, or `SUPPORT_SESSION_ENDED`. |

---

## What a support session can and cannot see

Support views are built from explicit field lists, not from the customer-facing responses.

| Can see | Cannot see |
| --- | --- |
| Ids, states, counts, sizes, timestamps | Schema, table, column or index names |
| Whether a failure happened (`has_error`) | Error text from a database or a failed operation |
| A restore's failure code, if it has the shape of a code | Migration versions, labels, checksums or SQL |
| Apply lease and import slot state | Connection names, hosts, URLs, certificates |
| Role counts | Member emails or names, workspace and backup names |

A value that could not be read is `null`, never an empty value that would read as healthy.

---

## GET /api/v1/support/session/workspace

Counts and states for the session's workspace.

### Frontend intent

The first screen of a support session: is the workspace active, how many people and connections does it have, and are migrations or backups piling up.

### Authentication

Support session token only.

### Request

No parameters. The workspace is the one the grant was issued for; it cannot be chosen.

### Response

Status: `200`

```json
{
  "workspace_id": "uuid",
  "is_active": true,
  "billing_tier": "team",
  "member_count": 3,
  "owner_count": 1,
  "admin_count": 1,
  "connection_count": 2,
  "migrations_applied": 12,
  "migrations_pending": 1,
  "backups_by_status": { "completed": 8, "failed": 1 }
}
```

### Backend behavior

- Counts come from the platform's own tables. Nothing is read from a customer database.
- The workspace name and member emails are never returned.

### Frontend behavior

- Show the numbers as given. There is nothing to drill into by name.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Overview returned. |
| `401` | Missing or invalid token, or `SUPPORT_SESSION_ENDED`. |

---

## GET /api/v1/support/session/connections

Connection states, with apply lease and import slot state.

### Frontend intent

Shows which connections are unreachable or stuck, and whether a migration lease or an import slot is the reason something cannot start.

### Authentication

Support session token only.

### Request

No parameters. At most 100 connections, newest first.

### Response

Status: `200`

```json
{
  "connections": [
    {
      "connection_id": "uuid",
      "status": "active",
      "lifecycle_state": "ready",
      "is_active": true,
      "created_at": "2026-11-01T09:00:00Z",
      "last_connected_at": "2026-11-20T09:55:00Z",
      "has_error": false,
      "apply_lease": { "held": true, "age_seconds": 840, "renewing": false },
      "import_slots_in_use": 1
    }
  ]
}
```

| Field | Notes |
| --- | --- |
| `apply_lease.renewing` | `true` while a live migration apply is renewing the lease. `false` means it was not renewed for three minutes and has no living holder. `null` means it could not be determined. |
| `apply_lease`, `import_slots_in_use` | `null` when Redis could not be read. This is unknown, not "no lease". |
| `has_error` | A connection error is recorded. The text is never shown. |

### Backend behavior

- Reads explicit columns only. The encrypted URL and certificates are never loaded, and no connection to the customer's database is opened.
- Names and hosts are never returned.

### Frontend behavior

- Offer the release-lease action only when `apply_lease.renewing` is `false`.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | List returned. |
| `401` | Missing or invalid token, or `SUPPORT_SESSION_ENDED`. |

---

## GET /api/v1/support/session/migrations

Migration states.

### Frontend intent

Shows whether migrations are applied, pending, rolled back or failed, without showing what they change.

### Authentication

Support session token only.

### Request

No parameters. At most 100 migrations, newest first by order.

### Response

Status: `200`

```json
{
  "migrations": [
    {
      "migration_id": "uuid",
      "connection_id": "uuid",
      "applied": false,
      "applied_at": null,
      "rolled_back_at": null,
      "has_error": true
    }
  ]
}
```

### Backend behavior

- Versions, labels, checksums, SQL and error text are never selected.
- `has_error` is true when an error is recorded for the migration.

### Frontend behavior

- Refer to a migration by its id and its connection. There is no human label to show.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | List returned. |
| `401` | Missing or invalid token, or `SUPPORT_SESSION_ENDED`. |

---

## GET /api/v1/support/session/backups

Backup and restore states.

### Frontend intent

Shows failed or stuck backups and restore sessions, with a restore's failure code when one exists.

### Authentication

Support session token only.

### Request

No parameters. At most 100 backups and 100 restore sessions, newest first.

### Response

Status: `200`

```json
{
  "backups": [
    {
      "backup_id": "uuid",
      "connection_id": "uuid",
      "status": "failed",
      "size_bytes": null,
      "created_at": "2026-11-20T02:00:00Z",
      "completed_at": null,
      "has_error": true
    }
  ],
  "restores": [
    {
      "restore_id": "uuid",
      "connection_id": "uuid",
      "state": "recovery_required",
      "failure_code": "SCHEMA_DRIFT",
      "created_at": "2026-11-20T03:00:00Z",
      "updated_at": "2026-11-20T03:05:00Z",
      "completed_at": null
    }
  ]
}
```

### Backend behavior

- Backup labels, storage keys, row and table counts and error text are never selected.
- `failure_code` is returned only if the stored value has the shape of a code (`A-Z`, `0-9`, `_`). Anything else is `null`.

### Frontend behavior

- Show `failure_code` as is. A `null` code with a failed state means the cause is not available to support.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Lists returned. |
| `401` | Missing or invalid token, or `SUPPORT_SESSION_ENDED`. |

---

## Fix actions

Support does not get write access. It gets a fixed menu of narrow actions. Each takes ids only, acts on the platform's own bookkeeping, returns no database content, is safe to repeat, and is written to the workspace audit log as `support.action` (or `support.action_refused`) with the ticket.

Two things the menu deliberately omits, because they would need a customer database connection or a new worker contract: re-running a connection health check, and retrying or cancelling background jobs.

All actions return the same shape.

```json
{
  "action": "release_apply_lease",
  "connection_id": "uuid",
  "changed": true,
  "count": 1
}
```

`changed: false` with `count: 0` means there was nothing to do. Repeating an action never fails because it already ran.

---

## POST /api/v1/support/session/connections/{connection_id}/release-apply-lease

Release a migration apply lease that no running migration is renewing.

### Frontend intent

A migration worker died mid-apply and left its lease behind, so no new apply can start on that connection. Support releases the lease so the owner can retry.

### Authentication

Support session token only.

### Request

Path parameter: `connection_id`, a connection in the session's workspace. No body.

### Response

Status: `200`

```json
{
  "action": "release_apply_lease",
  "connection_id": "uuid",
  "changed": true,
  "count": 1
}
```

### Backend behavior

- A running apply renews its lease every minute. The action releases the lease only when it has gone unrenewed for three minutes. A renewed lease, or one whose state cannot be determined, returns `409 LEASE_IN_USE` and is left alone: releasing a live lease could let a second apply start beside the first.
- If no lease exists, it returns `changed: false`.
- If the lease store cannot be read, or the release cannot be confirmed afterward, it returns `503 STORE_UNAVAILABLE` and never reports success.
- A connection from another workspace returns `404 CONNECTION_NOT_FOUND`.
- Audit: `support.action`, or `support.action_refused` with the reason.

### Frontend behavior

- Offer the button only when the connection's `apply_lease.renewing` is `false`.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Lease released, or there was none. |
| `401` | Missing or invalid token, or `SUPPORT_SESSION_ENDED`. |
| `404` | `CONNECTION_NOT_FOUND`. |
| `409` | `LEASE_IN_USE`. |
| `503` | `STORE_UNAVAILABLE`. |

---

## POST /api/v1/support/session/connections/{connection_id}/free-import-slots

Free import concurrency slots that belong to sessions that no longer exist.

### Frontend intent

An import session expired or was abandoned and its slot is still counted, so the owner is told another import is running. Support frees the dead slot.

### Authentication

Support session token only.

### Request

Path parameter: `connection_id`, a connection in the session's workspace. No body.

### Response

Status: `200`

```json
{
  "action": "free_import_slots",
  "connection_id": "uuid",
  "changed": true,
  "count": 2
}
```

`count` is how many slots were freed.

### Backend behavior

- A slot is freed only if its import session no longer exists. A slot whose session is still alive belongs to an import that may be running, and freeing it would let another import start past the plan's concurrency limit, so live slots are never touched.
- If every slot is live, the action returns `409 IMPORT_IN_PROGRESS`. Those slots free themselves when their session ends or expires.
- If there are no slots, or only dead ones were freed earlier, it returns `changed: false` and is not an error.
- Row metering is untouched, so this cannot be used to get past the import row cap.
- If the store cannot be read, it returns `503 STORE_UNAVAILABLE`.
- A connection from another workspace returns `404 CONNECTION_NOT_FOUND`.
- Audit: `support.action`, or `support.action_refused` with the reason.

### Frontend behavior

- Offer the button when the connection's `import_slots_in_use` is above zero. Expect `IMPORT_IN_PROGRESS` while an import is running.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Dead slots freed, or there were none. |
| `401` | Missing or invalid token, or `SUPPORT_SESSION_ENDED`. |
| `404` | `CONNECTION_NOT_FOUND`. |
| `409` | `IMPORT_IN_PROGRESS`. |
| `503` | `STORE_UNAVAILABLE`. |

---

## POST /api/v1/support/session/end

End the support session now.

### Frontend intent

Support calls this when the work is done, so the workspace is not left with an open session until it times out.

### Authentication

Support session token only.

### Request

No parameters and no body.

### Response

Status: `200`

```json
{
  "grant_id": "uuid",
  "workspace_id": "uuid",
  "ticket": "T-1001",
  "status": "revoked",
  "approved_at": "2026-11-20T10:05:00Z",
  "expires_at": "2026-11-20T11:05:00Z",
  "revoked_at": "2026-11-20T10:40:00Z"
}
```

### Backend behavior

- Sets the grant to `revoked`. It cannot be reopened. Calling it twice is safe.
- The workspace's owners and admins are emailed an end notice listing the actions taken. It is sent once.
- Audit: `support.session_ended`.

### Frontend behavior

- Discard the token after this call.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Session ended. |
| `401` | Missing or invalid token, or the session already ended. |

---

## GET /api/v1/workspaces/{workspace_id}/support-access

List support access requests for a workspace.

### Frontend intent

Workspace settings shows who asked for access, for which ticket, and whether a session is live, with a revoke button.

### Authentication

Workspace-scoped access token. Role `owner` or `admin`. A token for another workspace, a share-link guest, an impersonation token or a support token returns `403`.

### Request

Path parameter: `workspace_id`.

### Response

Status: `200`

```json
{
  "grants": [
    {
      "grant_id": "uuid",
      "workspace_id": "uuid",
      "ticket": "T-1001",
      "status": "active",
      "approved_at": "2026-11-20T10:05:00Z",
      "expires_at": "2026-11-20T11:05:00Z",
      "revoked_at": null
    }
  ]
}
```

### Backend behavior

- Newest first, at most 50 entries.
- Codes and the support admin's identity are never returned. The reason text is not returned.
- `status` is `expired` when a pending or active grant has run out of time.

### Frontend behavior

- Show a revoke button for `pending` and `active` entries.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | List returned. |
| `401` | Authentication required. |
| `403` | Not an owner or admin of this workspace. |

---

## POST /api/v1/workspaces/{workspace_id}/support-access/{grant_id}/revoke

End a support request or session immediately.

### Frontend intent

The workspace's way of saying no, or of stopping a session that is no longer wanted. It takes effect on the support token's next request.

### Authentication

Workspace-scoped access token. Role `owner` or `admin`.

### Request

Path parameters: `workspace_id`, `grant_id`. No body.

### Response

Status: `200`

```json
{
  "grant_id": "uuid",
  "workspace_id": "uuid",
  "ticket": "T-1001",
  "status": "revoked",
  "approved_at": "2026-11-20T10:05:00Z",
  "expires_at": "2026-11-20T11:05:00Z",
  "revoked_at": "2026-11-20T10:30:00Z"
}
```

### Backend behavior

- Revoking a `pending` request also discards its code. Revoking an `active` grant ends the session at once.
- Revoking twice, or revoking a grant that already ended, returns the grant unchanged.
- A grant that belongs to another workspace returns `404`.
- If a session was running, the workspace's owners and admins are emailed an end notice listing the actions taken. It is sent once. Revoking a request that never opened sends nothing.
- Audit: `support.access_revoked`.

### Frontend behavior

- After revoking, refresh the list.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Grant is revoked. |
| `401` | Authentication required. |
| `403` | Not an owner or admin of this workspace. |
| `404` | `GRANT_NOT_FOUND`. |

---

## Account recovery

An owner who has lost access to their account is fixed by support, after support has verified who they are. The flow is fixed:

1. Open a case with a ticket and a reason.
2. Record the identity verification: the method, and a note on what was checked. Documents are not stored.
3. Take an action: revoke every session, send a password reset link to the address on the account, or change the account's email.

Nothing can be done before step 2, and a verification authorizes actions for 24 hours. Superadmin accounts cannot be recovered this way, and you cannot open a case on your own account.

An email change is the sharpest action, so it has the most friction:

- A **second superadmin** must approve it. The one who proposed it cannot.
- After approval it **waits 60 minutes** (`ACCOUNT_RECOVERY_EMAIL_HOLD_MINUTES`).
- The **old address** is emailed two single-use links: **"This wasn't me, cancel"** and **"Yes, apply it now"**. The links exist only in that email. The API stores hashes and never returns them.
- When it applies, by the owner's link or by the hold running out, every session ends and both addresses are told.

### Console pages the emails link to

The email-change email goes to the account's old address and links to two console pages. Each page reads the `token` query parameter and posts it to a public API route. The token is never sent anywhere else.

| Email button | Console page | Posts to |
| --- | --- | --- |
| This wasn't me, cancel | `{APP_BASE_URL}/account-recovery/email-change/cancel?token=<token>` | `POST /api/v1/support/account-recovery/email-changes/cancel` |
| Yes, apply it now | `{APP_BASE_URL}/account-recovery/email-change/apply?token=<token>` | `POST /api/v1/support/account-recovery/email-changes/apply-now` |

Note that the apply page is `/apply` while the API route is `/apply-now`. `APP_BASE_URL` is the console origin from the server settings. Both pages must work without a signed-in session, because the owner has lost access. They should show the result (`cancelled`, `applied` or `failed`) and never display the token. The access-code and session emails do not link to a console page.

### Finding work and following a change

- A second superadmin lists `GET /api/v1/support/account-recovery/cases?awaiting_my_approval=true` to find email changes they may approve. Changes they proposed themselves are excluded.
- Every case carries an `email_change` summary (its latest change), so a case page can show `awaiting_approval`, `held`, `applied`, `cancelled` or `failed`, and when it applies, without a second call.
- Changes are always shown with a masked address. Tokens and hashes are never returned.

Recovery actions are audited with the support admin's id, the ticket and the case, under `recovery.*`.

---

## POST /api/v1/support/account-recovery/cases

Open a recovery case for an account.

### Frontend intent

Support starts here when an owner cannot get into their account. The case collects the ticket, the identity check and every action taken.

### Authentication

Bearer access token, superadmin only.

### Request

```json
{
  "user_id": "uuid",
  "ticket": "T-2001",
  "reason": "Owner lost their authenticator and email access"
}
```

| Field | Rules |
| --- | --- |
| `user_id` | The account to recover. |
| `ticket` | 3 to 64 characters of letters, digits, `.`, `_`, `#`, `-`. |
| `reason` | 10 to 1000 characters. |

### Response

Status: `201`

```json
{
  "case_id": "uuid",
  "user_id": "uuid",
  "ticket": "T-2001",
  "status": "open",
  "verified": false,
  "verified_at": null,
  "verification_method": null,
  "created_at": "2026-11-20T10:00:00Z"
}
```

### Backend behavior

- A superadmin target returns `403 CANNOT_RECOVER_SUPERADMIN`. Opening a case on yourself returns `403 SELF_RECOVERY`.
- The response never contains the account's email.
- Audit: `recovery.case_opened`.

### Frontend behavior

- Show the verification form next. Disable every action until `verified` is true.

### Status Codes

| Status | Meaning |
| --- | --- |
| `201` | Case opened. |
| `401` | Authentication required. |
| `403` | Not a superadmin, or the account cannot be recovered. |
| `404` | `USER_NOT_FOUND`. |
| `422` | Invalid body. |

---

## GET /api/v1/support/account-recovery/cases

List recovery cases.

### Frontend intent

The recovery inbox. A second superadmin opens it with `awaiting_my_approval=true` to find email changes that need their approval. Any superadmin uses it to find an account's cases or to see which are still open.

### Authentication

Bearer access token, superadmin only.

### Request

Query parameters, all optional:

| Parameter | Meaning |
| --- | --- |
| `status` | `open` or `closed`. |
| `user_id` | Only cases for this account. |
| `awaiting_my_approval` | `true` to show only cases whose latest change waits for approval and was not proposed by you. Default `false`. |
| `limit` | 1 to 100. Default 50. |
| `offset` | Default 0. |

### Response

Status: `200`

```json
{
  "cases": [
    {
      "case_id": "uuid",
      "user_id": "uuid",
      "ticket": "T-2001",
      "status": "open",
      "verified": true,
      "verified_at": "2026-11-20T10:05:00Z",
      "verification_method": "video_call",
      "created_at": "2026-11-20T10:00:00Z",
      "email_change": {
        "change_id": "uuid",
        "case_id": "uuid",
        "status": "awaiting_approval",
        "new_email_masked": "o***@n***.example",
        "requested_by": "uuid",
        "approved_by": null,
        "apply_after": null,
        "applied_at": null,
        "cancelled_at": null,
        "created_at": "2026-11-20T10:30:00Z"
      }
    }
  ],
  "limit": 50,
  "offset": 0
}
```

### Backend behavior

- Newest first. Each case carries its latest email change, or `null`.
- `awaiting_my_approval` never lists a change you proposed, since you cannot approve it.
- Emails are masked. Verification notes, tokens and hashes are never returned.

### Frontend behavior

- Poll or refresh this list to see a change move from `awaiting_approval` to `held`, then to `applied` or `cancelled`.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | List returned. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `422` | Invalid query parameter. |

---

## GET /api/v1/support/account-recovery/cases/{case_id}/email-changes

List a case's email changes.

### Frontend intent

The history of email changes on a case: a cancelled one and the replacement that followed, for example.

### Authentication

Bearer access token, superadmin only.

### Request

Path parameter: `case_id`.

### Response

Status: `200`

```json
{
  "changes": [
    {
      "change_id": "uuid",
      "case_id": "uuid",
      "status": "cancelled",
      "new_email_masked": "o***@n***.example",
      "requested_by": "uuid",
      "approved_by": "uuid",
      "apply_after": "2026-11-20T11:10:00Z",
      "applied_at": null,
      "cancelled_at": "2026-11-20T10:40:00Z",
      "created_at": "2026-11-20T10:30:00Z"
    }
  ]
}
```

### Backend behavior

- Newest first. Addresses are masked. Tokens and hashes are never returned.
- An unknown case returns `404 CASE_NOT_FOUND`.

### Frontend behavior

- Show `cancelled_at` or `applied_at` as the end of the change.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | List returned. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `CASE_NOT_FOUND`. |

---

## GET /api/v1/support/account-recovery/cases/{case_id}/email-changes/{change_id}

Read one email change.

### Frontend intent

The approval screen for the second superadmin, and the status line on a case page.

### Authentication

Bearer access token, superadmin only.

### Request

Path parameters: `case_id`, `change_id`.

### Response

Status: `200`

```json
{
  "change_id": "uuid",
  "case_id": "uuid",
  "status": "held",
  "new_email_masked": "o***@n***.example",
  "requested_by": "uuid",
  "approved_by": "uuid",
  "apply_after": "2026-11-20T11:10:00Z",
  "applied_at": null,
  "cancelled_at": null,
  "created_at": "2026-11-20T10:30:00Z"
}
```

### Backend behavior

- `status` is one of `awaiting_approval`, `held`, `applied`, `cancelled` or `failed`.
- A change that belongs to another case returns `404 CHANGE_NOT_FOUND`.
- `failed` means the account no longer matched what was approved when the change was applied, so nothing changed on the account.

### Frontend behavior

- Show the Approve button only when `status` is `awaiting_approval` and the signed-in superadmin is not `requested_by`.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Change returned. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `CASE_NOT_FOUND` or `CHANGE_NOT_FOUND`. |

---

## GET /api/v1/support/account-recovery/cases/{case_id}

Read a recovery case.

### Frontend intent

Reload a case to see whether identity is verified and whether it is still open.

### Authentication

Bearer access token, superadmin only.

### Request

Path parameter: `case_id`.

### Response

Status: `200`

```json
{
  "case_id": "uuid",
  "user_id": "uuid",
  "ticket": "T-2001",
  "status": "open",
  "verified": true,
  "verified_at": "2026-11-20T10:05:00Z",
  "verification_method": "video_call",
  "created_at": "2026-11-20T10:00:00Z",
  "email_change": {
    "change_id": "uuid",
    "case_id": "uuid",
    "status": "held",
    "new_email_masked": "o***@n***.example",
    "requested_by": "uuid",
    "approved_by": "uuid",
    "apply_after": "2026-11-20T11:10:00Z",
    "applied_at": null,
    "cancelled_at": null,
    "created_at": "2026-11-20T10:30:00Z"
  }
}
```

`email_change` is the case's latest email change, or `null` if there is none. Every route that returns a case includes it.

### Backend behavior

- The verification note is not returned; it stays in the case record.
- `verified` stays true after the 24-hour window, but actions then return `VERIFICATION_EXPIRED`.

### Frontend behavior

- Compare `verified_at` with the current time to warn before the 24-hour window ends.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Case returned. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `CASE_NOT_FOUND`. |

---

## POST /api/v1/support/account-recovery/cases/{case_id}/verification

Record that the account owner's identity was verified.

### Frontend intent

Support records how they checked who they are talking to. This is the gate for every action.

### Authentication

Bearer access token, superadmin only.

### Request

```json
{
  "method": "video_call",
  "note": "Matched face and billing details on a live call"
}
```

| Field | Rules |
| --- | --- |
| `method` | `government_id`, `video_call`, `billing_record` or `other`. |
| `note` | 20 to 2000 characters: what was checked and how it matched. Do not paste document contents. |

### Response

Status: `200`

The case, as in `GET /cases/{case_id}`, with `verified: true`.

```json
{
  "case_id": "uuid",
  "user_id": "uuid",
  "ticket": "T-2001",
  "status": "open",
  "verified": true,
  "verified_at": "2026-11-20T10:05:00Z",
  "verification_method": "video_call",
  "created_at": "2026-11-20T10:00:00Z"
}
```

### Backend behavior

- Records who verified, when, the method and the note.
- A second verification inside the 24-hour window returns `409 ALREADY_VERIFIED`. After it, a new one is accepted.
- Audit: `recovery.identity_verified`.

### Frontend behavior

- Make the note mandatory in the form. It is the accountability record.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Verification recorded. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `CASE_NOT_FOUND`. |
| `409` | `CASE_CLOSED` or `ALREADY_VERIFIED`. |
| `422` | Invalid body. |

---

## POST /api/v1/support/account-recovery/cases/{case_id}/revoke-sessions

Sign the account out everywhere.

### Frontend intent

The first step when an account may be compromised: every existing session stops working, so a thief is out before anything else is fixed.

### Authentication

Bearer access token, superadmin only.

### Request

Path parameter: `case_id`. No body.

### Response

Status: `200`

```json
{
  "case_id": "uuid",
  "action": "revoke_sessions",
  "done": true
}
```

### Backend behavior

- Requires an open case with a verification newer than 24 hours.
- Raises the account's auth version, so every access and refresh token issued before now is refused.
- Audit: `recovery.sessions_revoked`.

### Frontend behavior

- Tell the owner they will need to sign in again.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Sessions revoked. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `CASE_NOT_FOUND`. |
| `409` | `VERIFICATION_REQUIRED`, `VERIFICATION_EXPIRED` or `CASE_CLOSED`. |

---

## POST /api/v1/support/account-recovery/cases/{case_id}/password-reset

Email a password reset link to the address on the account.

### Frontend intent

For an owner who has the email address but not the password. The link goes to the account's own address, never to an address support types in.

### Authentication

Bearer access token, superadmin only.

### Request

Path parameter: `case_id`. No body.

### Response

Status: `200`

```json
{
  "case_id": "uuid",
  "action": "send_password_reset",
  "done": true
}
```

### Backend behavior

- Requires an open case with a verification newer than 24 hours.
- The address must be a verified one. Otherwise `409 EMAIL_NOT_VERIFIED`.
- Uses the normal reset token: one current token per account, valid for one hour, single use.
- Neither the token nor the address is returned.
- Audit: `recovery.password_reset_sent`.

### Frontend behavior

- Tell the owner to check their inbox. If they cannot reach it, the next step is an email change.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Reset link queued. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `CASE_NOT_FOUND` or `USER_NOT_FOUND`. |
| `409` | `VERIFICATION_REQUIRED`, `VERIFICATION_EXPIRED`, `CASE_CLOSED` or `EMAIL_NOT_VERIFIED`. |
| `503` | `RESET_UNAVAILABLE`. |

---

## POST /api/v1/support/account-recovery/cases/{case_id}/email-changes

Propose a new email address for the account.

### Frontend intent

For an owner who has lost access to their email. Support proposes the new address; a second superadmin must approve it.

### Authentication

Bearer access token, superadmin only.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `new_email` | string | Yes | The address the account's email should change to. Must be a valid email address. |

```json
{ "new_email": "owner@new-domain.example" }
```

### Response

Status: `201`

```json
{
  "change_id": "uuid",
  "case_id": "uuid",
  "status": "awaiting_approval",
  "new_email_masked": "o***@n***.example",
  "requested_by": "uuid",
  "approved_by": null,
  "apply_after": null,
  "applied_at": null,
  "cancelled_at": null,
  "created_at": "2026-11-20T10:30:00Z"
}
```

### Backend behavior

- Requires an open case with a verification newer than 24 hours.
- Refuses the current address (`EMAIL_UNCHANGED`), an address on another account (`EMAIL_IN_USE`), and a second change while one is open (`CHANGE_IN_PROGRESS`).
- Nothing changes on the account yet, and nobody is emailed yet.
- Audit: `recovery.email_change_requested`.

### Frontend behavior

- Show the masked address only. Tell the requester that a different superadmin has to approve.

### Status Codes

| Status | Meaning |
| --- | --- |
| `201` | Change proposed. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `CASE_NOT_FOUND`. |
| `409` | A verification, case, address or in-progress conflict. |
| `422` | Invalid email. |

---

## POST /api/v1/support/account-recovery/cases/{case_id}/email-changes/{change_id}/approve

Approve an email change as a second superadmin.

### Frontend intent

The second pair of eyes. Approval starts the hold and sends the owner the cancel and apply links.

### Authentication

Bearer access token, superadmin only. It must not be the superadmin who proposed the change.

### Request

Path parameters: `case_id`, `change_id`. No body.

### Response

Status: `200`

```json
{
  "change_id": "uuid",
  "case_id": "uuid",
  "status": "held",
  "new_email_masked": "o***@n***.example",
  "requested_by": "uuid",
  "approved_by": "uuid",
  "apply_after": "2026-11-20T11:10:00Z",
  "applied_at": null,
  "cancelled_at": null,
  "created_at": "2026-11-20T10:30:00Z"
}
```

### Backend behavior

- The proposer approving gets `403 SELF_APPROVAL`.
- Sets `apply_after` to now plus `ACCOUNT_RECOVERY_EMAIL_HOLD_MINUTES` (default 60).
- Emails the **old** address a cancel link and an apply-now link, each single use. If that email cannot be queued, the approval fails with `503 NOTICE_UNAVAILABLE`: the owner must always have a way to stop the change.
- The account's email does not change until the hold ends or the owner applies it.
- Audit: `recovery.email_change_approved`.

### Frontend behavior

- Show the apply time. Explain that the owner can cancel or apply sooner from their old inbox.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Change approved and held. |
| `401` | Authentication required. |
| `403` | Not a superadmin, or `SELF_APPROVAL`. |
| `404` | `CASE_NOT_FOUND` or `CHANGE_NOT_FOUND`. |
| `409` | `CHANGE_NOT_AWAITING`, or a verification or case conflict. |
| `503` | `NOTICE_UNAVAILABLE`. |

---

## POST /api/v1/support/account-recovery/cases/{case_id}/close

Close a recovery case.

### Frontend intent

Support closes the case when the owner is back in. A closed case allows no further actions.

### Authentication

Bearer access token, superadmin only.

### Request

Path parameter: `case_id`. No body.

### Response

Status: `200`

```json
{
  "case_id": "uuid",
  "user_id": "uuid",
  "ticket": "T-2001",
  "status": "closed",
  "verified": true,
  "verified_at": "2026-11-20T10:05:00Z",
  "verification_method": "video_call",
  "created_at": "2026-11-20T10:00:00Z"
}
```

### Backend behavior

- Closing twice is safe.
- Closing does not cancel an email change that is already held. The owner's links and the hold still apply.
- Audit: `recovery.case_closed`.

### Frontend behavior

- Remove the case from the open list.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Case closed. |
| `401` | Authentication required. |
| `403` | Not a superadmin. |
| `404` | `CASE_NOT_FOUND`. |

---

## POST /api/v1/support/account-recovery/email-changes/cancel

Cancel a pending email change from the owner's email link.

### Frontend intent

The page behind "This wasn't me, cancel". The owner needs no account access: the link in their old inbox is the proof.

### Authentication

None. The single-use `token` from the email is the credential. The route is rate limited per client.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `token` | string | Yes | The token from the emailed link. 20 to 200 characters. |

```json
{ "token": "the token from the link" }
```

### Response

Status: `200`

```json
{ "status": "cancelled" }
```

### Backend behavior

- Only a change that is still held can be cancelled. A wrong, used or expired token returns `400 INVALID_TOKEN`, with no hint which.
- Cancelling also voids the apply link. The account's email is unchanged.
- Audit: `recovery.email_change_cancelled`, with the actor recorded as the account owner.

### Frontend behavior

- Confirm the cancellation and suggest resetting the password, since someone asked for the change.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Change cancelled. |
| `400` | `INVALID_TOKEN`. |
| `429` | Too many attempts. |
| `503` | Rate limiting is temporarily unavailable. |

---

## POST /api/v1/support/account-recovery/email-changes/apply-now

Apply a pending email change at once from the owner's email link.

### Frontend intent

The page behind "Yes, apply it now", for an owner who asked for the change and does not want to wait out the hold.

### Authentication

None. The single-use `token` from the email is the credential. The route is rate limited per client.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `token` | string | Yes | The token from the emailed link. 20 to 200 characters. |

```json
{ "token": "the token from the link" }
```

### Response

Status: `200`

```json
{ "status": "applied" }
```

`status` is `failed` when the account no longer matches what was approved: its email changed in the meantime, or the new address was taken. Nothing changes on the account in that case.

### Backend behavior

- Only a held change can be applied. A wrong, used or expired token returns `400 INVALID_TOKEN`.
- Applying sets the new email, ends every session, voids both links, and emails both addresses. These happen together or not at all: if the two notices cannot be queued, nothing changes, the change stays held, the owner's link keeps working, and the call returns `503 NOTICE_UNAVAILABLE`. The sweep retries the change on its next run, so an address is never changed without the owner being told.
- The same application happens automatically when the hold runs out, through the `apply-due-account-email-changes` sweep.
- Audit: `recovery.email_change_applied` or `recovery.email_change_failed`, with the actor recorded as the account owner.

### Frontend behavior

- On `503`, ask the owner to try again; the link is still valid.
- After `applied`, send the owner to sign in with the new address.

### Status Codes

| Status | Meaning |
| --- | --- |
| `200` | Change applied, or `failed` as described. |
| `400` | `INVALID_TOKEN`. |
| `429` | Too many attempts. |
| `503` | `NOTICE_UNAVAILABLE`, or rate limiting is temporarily unavailable. |

---

## Changelog

- The `401`s of the support session token (`AUTHORIZATION_MISSING`, `TOKEN_INVALID`, `TOKEN_TYPE_INVALID`) carry the same closed `AuthErrorCode` set as the rest of the API. `detail` is now `{code, message}` where it used to be null, and `WWW-Authenticate` is unchanged.
- `403`s carry codes: `SUPERADMIN_REQUIRED` (staff routes), `WORKSPACE_SCOPE_MISMATCH` and `INSUFFICIENT_ROLE` (owner routes, with `required_role` and `current_role`). See [Coded 403s](./teams.md#coded-403s).
- Added owner-approved support access: access requests, a one-time emailed code, a 60-minute session, and owner revocation.
- Added reads for staff: your own access requests (list and read), recovery cases (list, with an awaiting-my-approval filter), and email changes (list and read). Cases now carry their latest `email_change`, and the console pages the emails link to are documented.
- Added account recovery: identity verification, session revocation, password reset links, and a two-superadmin email change with a hold and cancel or apply-now links.
- Added owner visibility: start and end emails, audit entries labelled as Calyphant support, and an expiry sweep so a session that times out is still reported.
- Added support fix actions: release a stale apply lease and free import slots.
- Added redacted support views: workspace overview, connections, migrations and backups. They contain states, counts and ids only.
- Added the support session token and its default-deny gate: it is refused on every route outside `/support/session`.
