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
| `INSUFFICIENT_ROLE` | 403 | Caller lacks owner or admin role. `detail` carries `required_role` and `current_role`; see [Role refusals](./teams.md#role-refusals). |
| `WORKSPACE_CONTEXT_REQUIRED` | 403 | The credential has no workspace. |
| `SHARE_GUEST_FORBIDDEN` | 403 | A share-link guest called the audit log. |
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
| `action` | string | No | Filter by exact action name (e.g. `migration.applied`). Legacy rows have no filterable action: they are only seen unfiltered. |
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
      "workspace_id": "5d5a4f7b-0a00-4c3c-8f3b-4f5d7e9a1b23",
      "action": "migration.applied",
      "resource_type": "migration",
      "resource_id": "4c4f3e6a-9f99-4b2b-be2a-3e4c6d8f0a12",
      "diff": {},
      "meta": {
        "connection_id": "6e6b5a8c-1b11-4d4d-9a4c-5a6e8f0b2c34",
        "version": "20260620_add_orders",
        "label": "add_orders",
        "generated_by": "manual",
        "checksum": "9f2c...",
        "force_apply": false
      },
      "ip_address": null,
      "created_at": "2026-06-20T12:00:00Z"
    }
  ],
  "limit": 100,
  "offset": 0
}
```

### Entry types

`entries` is a discriminated union on `action`. Narrowing on `action` narrows `resource_type`, `diff` and `meta` with it, so a client never guesses what a document holds. Every `diff` and `meta` is a closed object: no other keys appear. An action that records nothing in a column has `{}` there.

`ip_address` is always `null` here. Only platform admins read it (`GET /admin/audit`).

Fields that are optional inside a `diff` or `meta` are marked `?` below. They are absent from the stored document when the producer did not set them.

| Action | Resource type | `diff` | `meta` |
| --- | --- | --- | --- |
| `admin.ai_credit_grant`, `admin.ai_credit_deduct` | `workspace` | `quantity`, `reason` | none |
| `admin.api_key_revoked` | `api_key` | `target_user_id`, `key_name` | none |
| `admin.connection_unlocked`, `admin.connection_deleted` | `connection` | `connection_name` | none |
| `admin.diagnostics.overview` | `admin_diagnostics` | `overall_status` | `checks` |
| `admin.diagnostics.single` | `admin_diagnostics` | `status` | `check` |
| `admin.extensions.recalculate` | `extension_catalog` | `seeded_now`, `total_entries`, `refreshed`, `force_refresh_external` | none |
| `admin.flag.removed` | `feature_flag` | `flag`, `user_id` | none |
| `admin.flag.set` | `feature_flag` | `flag`, `enabled`, `ttl_days` | none |
| `admin.force_verify` | `user` | none | none |
| `admin.migration_rollback`, `admin.migration_force_applied` | `migration` | `migration_label`, `reason` | none |
| `admin.payment_refunded` | `payment` | `reason`, `amount`, `provider_refund_id` | none |
| `admin.rate_limit_override_removed` | `user` | `endpoint` | none |
| `admin.rate_limit_override_set` | `user` | `endpoint`, `limit`, `window` | none |
| `admin.subscription_cancel_failed` | `workspace` | `reason`, `error` | none |
| `admin.subscription_cancelled` | `workspace` | `reason` | none |
| `admin.system_flag_set` | `system_flag` | `enabled` | none |
| `admin.system_setting_changed` | `system_setting` | `value_length`, `value_preview` | none |
| `admin.temp_user_created` | `user` | `fake_tier`, `expires_at`, `expires_in_days` | none |
| `admin.user_ban_attempt_failed` | `user` | none | `bulk_operation`, `error` |
| `admin.user_banned`, `admin.user_unbanned` | `user` | none | `bulk_operation?` |
| `admin.user_data_exported` | `user` | none | `exported_email` |
| `admin.user_deleted`, `admin.temp_user_deleted` | `user` | `deleted_email` | none |
| `admin.user_impersonated` | `user` | none | `impersonated_email` |
| `admin.workspace_deleted` | `workspace` | `workspace_name` | none |
| `admin.workspace_owner_restored`, `admin.workspace_ownership_transferred` | `workspace` | `new_owner_id`, `new_owner_email` | none |
| `admin.workspace_subdomain_update` | `workspace` | `before`, `after` | `reason` |
| `admin.workspace_viewed`, `admin.workspace_data_exported` | `workspace` | none | none |
| `backup.create` | `backup` | none | `connection_id`, `format`, `schema_only` |
| `backup.delete` | `backup` | none | `connection_id`, `label`, `size_bytes`, `format` |
| `backup.recreate_tables` | `backup` | none | `connection_id`, `tables`, `status` |
| `backup.restore` | `backup` | none | `connection_id`, `job_id`, `strategy` (`skip`, `overwrite`, `review`, or for a restore session `handpick`, `diff_and_reconcile`, `rewind_then_restore`), `restore_session_id?`, `conflict_strategy?` |
| `connection.create` | `connection` | none | `name` |
| `connection.delete` | `connection` | none | none |
| `migration.applied` | `migration` | none | `connection_id`, `version`, `label`, `generated_by`, `checksum`, `force_apply` |
| `platform.catalog.upsert` | `extension_catalog` | `slug`, `source`, `is_update` | `display_name` |
| `query.execute` | `connection` | none | `statement_class`, `risk_level`, `sql_sha256`, `sql_preview`, `auth_method`, `attempt_id` (null on older rows) |
| `query.outcome` | `connection` | none | `attempt_id`, `outcome` (`ok`, `error`, `rolled_back`, `registered`, `refused`), `error_code` (`RLS_VIOLATION`, `MISSING_GRANT`, `READ_ONLY_SESSION` or null), `statement_classes` (effect per statement: `read`, `write`, `schema`, `opaque`, `maintenance`, ...), `migration_id` (for `registered`), `migration_status` (for `registered` and `refused`) |
| `recovery.case_closed` | `account_recovery_case` | none | `actor` |
| `recovery.case_opened` | `account_recovery_case` | none | `actor`, `ticket`, `target_user_id` |
| `recovery.email_change_requested`, `recovery.email_change_approved`, `recovery.email_change_cancelled`, `recovery.email_change_applied`, `recovery.email_change_failed` | `account_recovery_case` | none | `actor`, `change_id` |
| `recovery.identity_verified` | `account_recovery_case` | none | `actor`, `method` |
| `recovery.sessions_revoked`, `recovery.password_reset_sent` | `account_recovery_case` | none | `actor`, `ticket` |
| `support.access_granted` | `support_access_grant` | none | `actor`, `ticket`, `expires_at` |
| `support.access_requested` | `support_access_grant` | none | `actor`, `ticket`, `recipient_count` |
| `support.access_revoked` | `support_access_grant` | none | `actor`, `ticket` |
| `support.action` | `connection` | none | `actor`, `ticket`, `grant_id`, `action`, `changed`, `count` |
| `support.action_refused` | `connection` | none | `actor`, `ticket`, `action`, `reason` |
| `support.code_rejected` | `support_access_grant` | none | `actor`, `reason` |
| `support.session_ended` | `support_access_grant` | none | `actor`, `ticket`, `ended_by` |
| `table.export` | `table` | `format` (`json`, `sql`, `csv`, `sse_stream`), `rows_exported`, `truncated` | `table`, `schema`, `format`, `row_limit`, `connection_id` |
| `table_row.insert`, `table_row.update`, `table_row.delete` | `table_row` | `before`, `after` | `connection_id`, `table`, `schema`, `pk_column`, `snapshot_format` |

#### Rows this contract does not classify

An audit row is never rewritten or dropped. A row whose action is not listed, or whose stored documents no longer match their action, comes back as `action: "legacy_unclassified"`:

| Field | Notes |
| --- | --- |
| `recorded_action` | The stored action string. |
| `resource_type` | The stored resource type, or `null`. |
| `diff`, `meta` | The stored documents, untouched. Any JSON object. |

New writes never produce this. A producer hands over a typed payload for a listed action, so an unlisted action cannot be written. If a client sees `legacy_unclassified`, show `recorded_action` and the raw documents and do not try to interpret them.

#### Notes for readers of the table

- `admin.workspace_deleted`, `admin.user_deleted`, `admin.connection_deleted` and similar record the name or email as it was, because the target no longer exists.
- `table_row.*` entries carry the workspace in `workspace_id`, the connection in `meta.connection_id`, and a `resource_id` of `{connection_id}:{schema}.{table}:{pk}`, so one workspace's or connection's history is never another's. Entries written before this carry neither. They carry the row before and after as JSON in the encoding `snapshot_format` names. `{}` means there was no such image (an insert has no `before`, a delete no `after`).
- `support.*` and `recovery.*` entries carry `actor`, which says who acted: `Calyphant support`, or `account owner` for a change the account holder applied or cancelled from their own email link.
- `query.execute` stores a SHA-256 of the statement and its first 200 characters, never the full statement. It is written before the statement runs; the `query.outcome` row with the same `attempt_id` is appended once it has run, so an attempt with no outcome row means the worker stopped in between. Rows are never updated.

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

## Changelog

| Date | Type | Breaking | Summary |
| --- | --- | --- | --- |
| 2026-12-01 | Contract | No | New `query.outcome` action, appended after each non-read `query.execute` (which gains `attempt_id`): `ok`, `error`, `rolled_back`, `registered` or `refused`. `generated_by` gains `query_editor`. |
| 2026-11-23 | Fixed | No | `table.export` records are now written for CSV and SSE stream exports (`format` `csv`, `sse_stream`); they failed validation and were silently dropped. `backup.restore` accepts the restore-session strategies in `strategy`; starting a restore from a session failed after the job was queued. |
| 2026-11-22 | Contract | No | `403`s carry codes: `INSUFFICIENT_ROLE`, `WORKSPACE_CONTEXT_REQUIRED`, `SHARE_GUEST_FORBIDDEN`. They documented `FORBIDDEN` but returned a bare message. See [Coded 403s](./teams.md#coded-403s). |
