# Audit Documentation

## Overview

The Audit domain provides a workspace-scoped audit trail of administrative, schema, and migration operations. It allows workspace owners and admins to inspect actor-attributed actions, security events, and configuration changes within their workspace.

### Base URL

```txt
/api/v1/audit
```

### Authentication

All routes require `Authorization: Bearer <access_token>`. The caller must have `owner` or `admin` role in the active workspace. Share-link guest sessions are rejected (`403 Forbidden`).

### Headers

| Header | Required | Description |
| --- | --- | --- |
| `Authorization` | Yes | `Bearer <token>` — workspace owner or admin |

### Error Codes

| Code | HTTP | Description |
| --- | --- | --- |
| `FORBIDDEN` | 403 | Workspace context is missing or caller lacks owner/admin role. |
| `UNAUTHORIZED` | 401 | Authentication token is missing, expired, or invalid. |

---

## GET /

List audit log entries for the current workspace.

### Frontend intent

Call this route to display workspace audit history or filter actions by actor, action type, or timestamp range.

### Authentication

Bearer token required (`owner` or `admin` role in current workspace).

### Request

Query parameters:

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `action` | string | No | Filter by exact action name (e.g. `migration.applied`). |
| `resource_type` | string | No | Filter by resource type (e.g. `migration`, `connection`). |
| `actor_id` | UUID | No | Filter by user ID of the actor who performed the action. |
| `since` | datetime (ISO 8601) | No | Only return entries created at or after this timestamp. |
| `limit` | integer | No | Max entries to return (default `100`, min `1`, max `200`). |
| `offset` | integer | No | Offset for pagination (default `0`, min `0`). |

### Response

Status: `200`

```json
{
  "entries": [
    {
      "id": "2a2d1c4e-7d77-4f0f-9c08-1c2a4b6d8e90",
      "actor_id": "3b3e2d5f-8e88-4a1a-ad19-2d3b5c7e9f01",
      "action": "migration.applied",
      "resource_type": "migration",
      "resource_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
      "meta": {},
      "diff": {},
      "created_at": "2026-06-20T12:00:00Z"
    }
  ],
  "limit": 100,
  "offset": 0
}
```

### Backend behavior

- Validates that caller has an active workspace context and owner/admin role.
- Queries `audit_logs` filtered by the caller's `workspace_id`.
- Applies optional filters (`action`, `resource_type`, `actor_id`, `since`).
- Returns entries ordered by `created_at` descending.

### Frontend behavior

- Render the audit log timeline with pagination using `limit` and `offset`.
- Allow filtering by actor and action type.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Audit log entries retrieved successfully. |
| `401` | Missing or invalid authentication token. |
| `403` | User lacks owner or admin permissions in the workspace. |
