# Notifications Documentation

## Overview

The notifications domain manages in-app notification state, email delivery orchestration, and transient WebSocket toast dispatch for all system events. It owns the user's notification inbox (list, read, pin, archive, delete), controls delivery routing through the Event Matrix, and provides durable outbox-based email dispatch via Celery. The frontend uses this domain to render the notification inbox, badge counts, and handle notification lifecycle actions.

### Base URL

```txt
/api/v1/notifications
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. There are no public or share-link routes in this domain.

### Headers

| Header          | Required        | Description        |
| --------------- | --------------- | ------------------ |
| `Authorization` | Yes             | `Bearer <token>`   |
| `Content-Type`  | Yes (mutations) | `application/json` |

### Error Envelope

All errors from this domain use the standard Calyphant error envelope:

```json
{
  "error": "Human-readable message",
  "code": "MACHINE_READABLE_CODE",
  "detail": null,
  "request_id": "uuid"
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `error` | string | Human-readable description. Display to user or log. |
| `code` | string | Machine-readable code. Switch on this value. |
| `detail` | object \| array \| null | Additional context. For `VALIDATION_ERROR`, contains an array of per-field errors. |
| `request_id` | string \| null | Correlation ID for support/debugging. |

For `422 VALIDATION_ERROR`, the `detail` array contains entries shaped as:

```json
{
  "loc": ["body", "pin_state"],
  "msg": "Field required",
  "type": "missing",
  "field": "body → pin_state",
  "message": "Field required"
}
```

### Error Codes

#### Domain-Wide Codes

These codes may appear on any route in this domain.

| Code | HTTP | When |
| --- | --- | --- |
| `HTTP_ERROR` | 401 | Missing, expired, or invalid Bearer token. Detail string describes the specific auth failure. |
| `VALIDATION_ERROR` | 422 | Request validation failed — `detail` contains per-field error array. |
| `INTERNAL_ERROR` | 500 | Unexpected server error. Do not retry automatically. |

#### Route-Specific Codes

| Code | HTTP | Routes | When |
| --- | --- | --- | --- |
| `HTTP_ERROR` | 404 | `PATCH /{id}/read`, `PATCH /{id}/pin`, `DELETE /{id}`, `PATCH /{id}/restore`, `DELETE /{id}/hard` | Notification not found, not owned by caller, or not in the expected lifecycle state. |

---

## GET /

List the authenticated user's notifications with pagination, filtering, and pinned-first ordering.

### Frontend intent

Render the notification inbox. Default call on inbox open shows active (non-archived) notifications. Pass `include_deleted=true` to render the Archive/Trash view. Pinned items always float to the top regardless of date.

### Authentication

Bearer token required.

### Request

Query parameters:

| Parameter | Type | Required | Default | Constraints | Notes |
| --- | --- | --- | --- | --- | --- |
| `unread_only` | boolean | No | `false` | — | Filter to unread notifications only |
| `include_deleted` | boolean | No | `false` | — | Include soft-deleted (archived) notifications |
| `limit` | integer | No | `50` | `1–200` | Page size. Values outside range return 422. |
| `offset` | integer | No | `0` | `>= 0` | Pagination offset |

### Response

Status: `200`

```json
[
  {
    "id": "uuid",
    "kind": "billing_payment_succeeded",
    "title": "Payment received",
    "body": "Your payment of $29.00 was processed successfully.",
    "action_url": "/billing",
    "read": false,
    "is_pinned": true,
    "created_at": "2026-06-27T14:30:00+00:00",
    "deleted_at": null
  }
]
```

| Field | Type | Notes |
| --- | --- | --- |
| `id` | UUID string | Stable identifier for all subsequent operations. |
| `kind` | string | Event type from the Event Matrix. Use for icon/color mapping. |
| `title` | string | Primary display text. |
| `body` | string \| null | Secondary text. May be null for toast-only events. |
| `action_url` | string \| null | Deep link for click-through. Relative to app root. null means no action. |
| `read` | boolean | Whether the user has marked this notification as read. |
| `is_pinned` | boolean | Pinned notifications sort above unpinned regardless of date. |
| `created_at` | ISO 8601 UTC | When the notification was created. |
| `deleted_at` | ISO 8601 UTC \| null | null if active. Timestamp if soft-deleted (archived). |

### Backend behavior

- Filters by `user_id` from the authenticated token.
- Default query excludes soft-deleted notifications (`deleted_at IS NULL`).
- Ordering: `is_pinned DESC`, `created_at DESC`.
- Backed by composite index for consistent sub-10ms performance.

### Frontend behavior

- Use `kind` to select icon, color, and category grouping.
- Use `action_url` for click-through navigation. If null, the notification is informational only.
- Poll `GET /unread-count` for badge updates, or subscribe to WebSocket toasts for real-time.
- Implement infinite scroll using `offset` increments of `limit`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. Returns array (may be empty). |
| `401` | Missing or invalid token. |
| `422` | Query parameter validation failure (e.g., `limit` > 200). `code: "VALIDATION_ERROR"` with per-field `detail` array. |

---

## GET /unread-count

Return the count of unread, non-archived notifications for the authenticated user.

### Frontend intent

Drive the notification badge count in the nav bar. Call on app load and after any read/archive/restore action.

### Authentication

Bearer token required.

### Request

No parameters.

### Response

Status: `200`

```json
{
  "unread": 7
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `unread` | integer | Count of notifications where `read=false` and `deleted_at IS NULL`. |

### Backend behavior

- Single `COUNT(*)` query filtered by `user_id`, `read=false`, `deleted_at IS NULL`.

### Frontend behavior

- Update badge immediately on response.
- Optimistically decrement when marking as read; re-fetch to reconcile.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Success. |
| `401` | Missing or invalid token. |

---

## PATCH /{notification_id}/read

Mark a single notification as read.

### Frontend intent

Called when the user clicks or expands a notification. Update the read state in the local list and decrement the unread badge.

### Authentication

Bearer token required.

### Request

No body. `notification_id` is a path parameter (UUID).

### Response

Status: `200`

```json
{
  "read": true
}
```

### Backend behavior

- Updates `read=true` where `id` matches and `user_id` matches the caller.
- If no row matches, returns 404. This covers both nonexistent IDs and notifications belonging to other users.
- Idempotent — marking an already-read notification returns 200.

### Frontend behavior

- Optimistically set `read: true` in local state.
- Decrement unread badge by 1 (if previously unread).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Notification marked as read. |
| `401` | Missing or invalid token. |
| `404` | Notification not found or not owned by caller. `code: "HTTP_ERROR"`. |

---

## PATCH /{notification_id}/pin

Toggle the pinned state of a notification.

### Frontend intent

Called when the user pins or unpins a notification. Pinned notifications sort to the top of the inbox.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `pin_state` | boolean | Yes | `true` to pin, `false` to unpin. |

```json
{
  "pin_state": true
}
```

### Response

Status: `200`

```json
{
  "is_pinned": true
}
```

### Backend behavior

- Updates `is_pinned` where `id` and `user_id` match.
- Idempotent — setting the same state returns 200.

### Frontend behavior

- Optimistically update `is_pinned` in local state.
- Re-sort the inbox list to float pinned items to top.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Pin state updated. |
| `401` | Missing or invalid token. |
| `404` | Notification not found or not owned by caller. `code: "HTTP_ERROR"`. |
| `422` | Missing or invalid `pin_state` in body. `code: "VALIDATION_ERROR"` with per-field `detail` array. |

---

## DELETE /{notification_id}

Soft-delete (archive) a notification.

### Frontend intent

Called when the user swipes away or archives a notification. Show an "Undo" toast that calls `PATCH /{id}/restore` within ~5 seconds.

### Authentication

Bearer token required.

### Request

No body. `notification_id` is a path parameter (UUID).

### Response

Status: `200`

```json
{
  "archived": true
}
```

### Backend behavior

- Sets `deleted_at` to current UTC timestamp.
- The notification remains in the database and is excluded from default inbox queries.
- Idempotent — archiving an already-archived notification returns 200 (updates timestamp).

### Frontend behavior

- Remove from active inbox view.
- Show undo toast with restore action.
- Decrement unread badge if the notification was unread.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Notification archived. |
| `401` | Missing or invalid token. |
| `404` | Notification not found or not owned by caller. `code: "HTTP_ERROR"`. |

---

## PATCH /{notification_id}/restore

Restore a soft-deleted (archived) notification back to the active inbox.

### Frontend intent

Called from the "Undo" toast after an archive action, or from the Archive view's restore button.

### Authentication

Bearer token required.

### Request

No body. `notification_id` is a path parameter (UUID).

### Response

Status: `200`

```json
{
  "restored": true
}
```

### Backend behavior

- Clears `deleted_at` back to null.
- Only operates on notifications that are currently archived (`deleted_at IS NOT NULL`). Returns 404 for active notifications.

### Frontend behavior

- Move the notification back to the active inbox.
- Increment unread badge if the notification is unread.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Notification restored. |
| `401` | Missing or invalid token. |
| `404` | Notification not found, not owned by caller, or not currently archived. `code: "HTTP_ERROR"`. |

---

## DELETE /{notification_id}/hard

Permanently delete an archived notification. Non-recoverable.

### Frontend intent

Called when emptying the trash/archive view. Always show a confirmation dialog before calling this endpoint. This action cannot be undone.

### Authentication

Bearer token required.

### Request

No body. `notification_id` is a path parameter (UUID).

### Response

Status: `204 No Content`

No response body.

### Backend behavior

- Permanently deletes the row from the database.
- Only operates on archived notifications (`deleted_at IS NOT NULL`). Returns 404 for active notifications — prevents accidental permanent deletion of inbox items.

### Frontend behavior

- Remove from archive view.
- Do not offer undo — the deletion is permanent.

### Status Codes

| Code | When |
| --- | --- |
| `204` | Notification permanently deleted. |
| `401` | Missing or invalid token. |
| `404` | Notification not found, not owned by caller, or not currently archived. `code: "HTTP_ERROR"`. |

---

## Event Matrix Reference

The Event Matrix defines which channels each system event uses. This is not an API endpoint — it's a reference for understanding which events produce in-app notifications, emails, and/or toasts.

### Notification Kinds

| Kind | In-App | Email | Toast | Priority | Sender |
| --- | --- | --- | --- | --- | --- |
| `user_verify_email` | — | Yes | — | High | system |
| `user_signup` | — | Yes | — | High | ceo |
| `password_reset` | — | Yes | — | High | system |
| `password_changed` | — | Yes | — | High | system |
| `email_change` | — | Yes | — | High | system |
| `security_new_login` | Yes | Yes | — | High | system |
| `team_invite_received` | Yes | Yes | — | High | system |
| `team_invite_accepted` | Yes | — | — | Medium | system |
| `team_role_changed` | Yes | — | — | Medium | system |
| `db_connection_success` | — | — | Yes | Low | system |
| `db_connection_failed` | Yes | — | Yes | High | system |
| `schema_migration_success` | Yes | — | — | Medium | system |
| `schema_migration_failed` | Yes | Yes | — | High | system |
| `backup_completed` | Yes | — | — | Low | system |
| `backup_failed` | Yes | Yes | — | High | system |
| `billing_checkout_created` | — | — | — | Low | system |
| `billing_checkout_expired` | Yes | — | — | Medium | system |
| `billing_payment_succeeded` | Yes | Yes | Yes | High | system |
| `billing_payment_failed` | Yes | Yes | Yes | High | system |
| `billing_invoice_created` | Yes | Yes | — | High | system |
| `billing_subscription_upgraded` | Yes | Yes | Yes | High | ceo |
| `billing_subscription_downgraded` | Yes | Yes | — | High | ceo |
| `billing_subscription_cancelled` | Yes | Yes | — | High | ceo |
| `billing_subscription_expired` | Yes | Yes | — | High | ceo |
| `billing_ai_refill_purchased` | Yes | Yes | Yes | High | system |
| `billing_workspace_slot_purchased` | Yes | Yes | Yes | High | system |
| `billing_webhook_failed` | — | Yes | — | High | system |
| `platform_update` | Yes | Yes | — | Low | ceo |
| `admin_diagnostic_success` | — | — | Yes | Low | system |
| `admin_diagnostic_failed` | Yes | — | Yes | High | system |
| `connection_baseline_ready` | Yes | — | — | Medium | system |
| `connection_baseline_automatic_failed` | Yes | Yes | Yes | High | system |
| `connection_baseline_retry_failed` | Yes | Yes | Yes | High | system |
| `connection_baseline_reonboard_started` | Yes | — | — | Medium | system |
| `connection_baseline_reonboard_succeeded` | Yes | — | Yes | Medium | system |
| `connection_baseline_reonboard_failed` | Yes | Yes | Yes | High | system |
| `connection_baseline_anchor_required` | Yes | Yes | Yes | High | system |

### How to use the Event Matrix

- **In-App = Yes**: The notification will appear in `GET /` responses.
- **Email = Yes**: An email is queued via the outbox relay. Delivery is async and subject to per-recipient rate limits.
- **Toast = Yes**: A transient WebSocket event is broadcast to workspace members. Not persisted — if the user is offline, they will not see it.
- **Sender = ceo**: Email comes from the founder's address (personal tone). **Sender = system**: Email comes from the platform address (operational tone).
- **`billing_checkout_created`**: Intentionally has no channels — exists for audit/enum completeness only.

### Rate Limits

| Scope | Limit | Window |
| --- | --- | --- |
| Per-recipient email enqueue | 200 | 1 hour |
| Per-user in-app notifications | 500 | 1 hour |
| Per-workspace event fan-out | 300 | 1 minute |
| Repeat suppression (non-High priority) | Deduplicated | 5 minutes |

High-priority events (`priority: "High"`) bypass in-app rate limits and repeat suppression. Email rate limits for High-priority events bypass per-recipient caps.

---

## Changelog

### 2026-06-29 NON-BREAKING

#### Fixed

- Error envelope shape corrected to match real implementation: `{"error": "...", "code": "...", "detail": ..., "request_id": "..."}`. Previous documentation referenced an `{"error": {"code": ..., "message": ..., "field": ..., "meta": ...}}` envelope that does not exist in this codebase.
- Domain-wide error codes table replaced. Old codes `token_expired`, `token_invalid`, `not_found` were never emitted by the backend — the actual codes are `HTTP_ERROR` (from `HTTPException`), `VALIDATION_ERROR` (from Pydantic), and `INTERNAL_ERROR` (from unhandled exceptions).
- Per-route status code tables now include the machine-readable `code` value the frontend should switch on.
- Added `422` validation error `detail` array structure documentation showing the per-field error shape.

#### Frontend Migration

- If switching on error `code` values: use `HTTP_ERROR` for 401/404 responses and `VALIDATION_ERROR` for 422 responses (not the previously documented `token_expired`, `token_invalid`, or `not_found`).
- Parse `detail` on 422 responses as an array of `{loc, msg, type, field, message}` objects.
- Use `request_id` from error responses for support/debugging correlation.

---

### 2026-06-27 BREAKING

#### Changed

- `PATCH /{notification_id}/pin`: `pin_state` moved from query parameter to JSON request body. Send `{"pin_state": true}` instead of `?pin_state=true`.
- `GET /`: `limit` parameter now enforced with `ge=1, le=200`. Previously unbounded.
- `GET /`: `offset` parameter now enforced with `ge=0`.
- `PATCH /{notification_id}/restore`: Now returns 404 for notifications that are not currently archived (`deleted_at IS NULL`). Previously returned 200 with no-op.
- `DELETE /{notification_id}/hard`: Now returns 404 for notifications that are not currently archived. Previously allowed permanent deletion of active inbox items.

#### Frontend Migration (2026-06-27)

- Update pin toggle to send `{"pin_state": true/false}` as JSON body instead of query parameter.
- Ensure `limit` values are within `1–200`. Requests outside this range now return 422.
- Handle 404 on restore for non-archived notifications — do not retry.
- Handle 404 on hard delete for non-archived notifications — the item must be archived first.
