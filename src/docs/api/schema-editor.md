# Schema Editor API

## Overview

The schema editor domain provides a visual, non-destructive interface for managing PostgreSQL database structures. It covers table, column, index, constraint, sequence, enum, RLS policy, and comment operations through a unified DDL pipeline. Every mutating endpoint returns a `SqlPreviewResponse` containing the generated SQL, risk classification, affected objects, and migration metadata. Destructive and security-sensitive operations are registered as migrations and need a single-use confirmation token that the registry issues for that exact plan; resubmit with `confirmed=true` and the token to apply. After every successful DDL execution, a `schema_changed` WebSocket event is broadcast to the workspace channel.

### Base URL

```txt
/api/v1/schema
```

### Authentication

All routes require `Authorization: Bearer <access_token>`.

### Headers

| Header | Required | Description |
| --- | --- | --- |
| `Authorization` | Yes | `Bearer <token>` |
| `Content-Type` | Yes (mutations) | `application/json` |

### Permission Guard

Every mutating endpoint (any endpoint whose operation is not a pure read) enforces two independent checks, in this order, **regardless of `dry_run`**:

1. **Actor authorization.** The calling principal must hold workspace role `owner`, `admin`, or `editor`. Share-link guests are always rejected. This check runs even when `dry_run=true` — a preview still executes real DDL against the live connection inside a rolled-back transaction, so a `dry_run=true` request from a `viewer`-role member or a share-link guest is rejected with `403` before that DDL runs, not silently allowed through. Read-only introspection endpoints (`GET` routes under this domain) are not gated by this check and remain open to any workspace member.
2. **Connection privilege.** `Connection.capabilities.access.can_write` is checked before opening a database connection (see [Connections](./connections.md#capabilitiesaccess)). A connection that cannot write, or whose role can change rows but cannot create objects in the connection's schema (`access.can_ddl` is `false`), receives HTTP 403 `READ_ONLY_CONNECTION`, and one whose write access has not been verified yet receives `ACCESS_UNVERIFIED`, each with a structured error containing `code`, `hint`, `current_role`, and `missing_privileges`. This check only applies when the request would actually write (`dry_run=false`). A dry run still executes the DDL as the connection's role and rolls back, so when that role is not known (the access check never completed) it is refused with `ACCESS_UNVERIFIED` too.

### Migration Registration and Confirmation

Non-`dry_run` mutating requests are registered as migrations through the migration registry (`register_schema_change`), which is the layer that actually enforces `confirmed`/`confirm_token` and produces the applied/pending result. A `dry_run=true` request never reaches the registry — it returns a preview only, and no token from a `dry_run=true` call exists or is valid for a later `confirmed=true` submission. Treat `dry_run` previews and real applies as two distinct request/response cycles: get a preview, then submit the same parameters with `dry_run=false` (and `confirmed`/`confirm_token` if the response asked for confirmation) to apply.

**Confirmation tokens.**

1. Submit the real request (`dry_run=false`) without a token. A change that needs confirmation answers `200` with `status: "blocked"`, `code: "CONFIRMATION_REQUIRED"` and `requires_confirmation: true`.
2. The token is in `warnings`, on the entry whose `code` is `CONFIRMATION_CHALLENGE`: `{ "code": "CONFIRMATION_CHALLENGE", "confirm_token": "…", "expires_in_seconds": 600 }`. **This is the only place a token appears.** `SqlPreviewResponse` has no top-level `confirm_token`. Read `expires_in_seconds` rather than assuming a lifetime (it is 600, ten minutes).
3. Show the SQL and risk to the user, then resubmit the same request with `confirmed: true` and `confirm_token` set to that token. The routes that take a body (every route except `GET`) read both from the body. `DELETE /tables/{table_name}` and `DELETE /indexes/{index_name}` also take them in a body.
4. A token is single use and bound to the user, the connection and the exact change. It is spent the moment it is checked, even when it is refused. A refused token answers `200` with `status: "blocked"`, `code: "CONFIRMATION_INVALID"` and **a new `CONFIRMATION_CHALLENGE` warning**: send the same request again with the new token. Two submits racing on one token cannot both pass.
5. If the server cannot issue a token (its token store is unavailable) the answer is `code: "CONFIRMATION_UNAVAILABLE"` with no `CONFIRMATION_CHALLENGE` warning. Do not offer a confirm button. Retry the request in a moment.

Extension install and uninstall (`extensions.md`) use the same flow.

**Rollback SQL.** A registered change is stored with rollback SQL (`down_sql`) wherever an exact undo exists, so it can be rolled back through the migrations routes:

| Change | Rollback SQL |
| --- | --- |
| Create table, rename table, add column, create policy, create enum, create sequence | Drop or rename back. |
| Create, rename or drop index | Drop it, rename it back, or recreate it from its definition (`pg_get_indexdef`) read before the drop. |
| Add FK, primary key, check or unique constraint; rename FK | Drop the constraint, or rename it back. |
| Drop constraint, alter FK | Re-add the constraint as it was before the change. Not built for `cascade: true`, which also drops dependent constraints. |
| Grant, revoke | Exactly what the change added or removed: privileges the grantee held before are left alone, and a grant that only adds `WITH GRANT OPTION` is undone with `REVOKE GRANT OPTION FOR`. Not built for `PUBLIC`. |
| Alter sequence | Its previous increment, bounds, cache and cycle, plus its position when the change restarted it. |
| Alter or drop policy | The policy recreated as it was before. |
| Table or column comment | The previous comment, or none. |
| Rename enum value | Rename it back. |
| Enable, disable, force or no-force RLS | Both RLS flags as they were before. |

The state these are built from is read when the change is registered. A later apply is held to `base_schema_epoch`, so a schema that moved in between refuses the apply rather than leaving stale rollback SQL. If the read fails, the change is still registered, without rollback SQL.

Changes that lose data have no rollback SQL and are stored with a `reversibility_justification` saying why: drop table, drop column, alter column (it can rewrite values), drop enum, add enum value (PostgreSQL cannot remove one) and drop sequence. Undoing them needs a backup restore.

### WebSocket Broadcasts

After every successful DDL execution, a `schema_changed` event is broadcast to the workspace WebSocket channel. The frontend should debounce by 250ms and refetch affected data rather than polling.

### Risk Levels

| Level | Meaning |
| --- | --- |
| `safe` | Metadata-only operation (rename, comment) |
| `normal` | Standard DDL with no data risk |
| `risky` | May fail on populated tables or narrow existing types |
| `destructive` | Drops data, columns, tables, or constraints |
| `security_sensitive` | Changes RLS, policies, or access control |

### SqlPreviewResponse Shape

Every DDL endpoint returns this shape:

```json
{
  "sql": ["CREATE TABLE ..."],
  "status": "applied",
  "code": null,
  "dry_run": false,
  "error": null,
  "requires_confirmation": false,
  "message": "Execution successful.",
  "extensions_required": [],
  "affected_objects": [
    {
      "type": "table",
      "schema_name": "public",
      "name": "users",
      "table_name": null,
      "operation": "create"
    }
  ],
  "risk_level": "normal",
  "risk_reasons": ["Creates primary-key constraints for the new table."],
  "conflicts": [],
  "warnings": [],
  "next_actions": [],
  "current_schema_epoch": 5,
  "client_schema_epoch": 4,
  "migration_id": null,
  "migration_version": null,
  "migration_label": null,
  "projected_stale_schema_decision": null,
  "projection_banner": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `sql` | array of strings | Generated SQL statements. |
| `status` | string or null | `"applied"`, `"blocked"`, `"failed"`, or null (dry_run preview). |
| `code` | string or null | Stable machine code when `status` is `blocked`, `failed`, `needs-review`, `queued` or refresh-needed. A **closed** set, published in OpenAPI as an enum: see [Registry refusals](#registry-refusals-http-200). |
| `dry_run` | boolean | Whether this was a preview-only execution. |
| `error` | string or null | Human-readable error message on failure. |
| `requires_confirmation` | boolean | True when the change must be confirmed before it applies. The token is the `confirm_token` of the `CONFIRMATION_CHALLENGE` entry in `warnings` (see [Confirmation tokens](#migration-registration-and-confirmation)). |
| `message` | string or null | Human-readable result or instruction message. |
| `extensions_required` | array of strings | PostgreSQL extensions that must be installed (e.g. `["vector"]`). |
| `affected_objects` | array of objects | Objects affected by this operation. Each has `type`, `schema_name`, `name`, `table_name`, `operation`. |
| `risk_level` | string or null | One of the risk levels above. |
| `risk_reasons` | array of strings | Human-readable explanations for the risk classification. |
| `conflicts` | array of objects | Migration conflicts detected. |
| `warnings` | array of objects | Non-blocking warnings. |
| `next_actions` | array of objects | Suggested follow-ups, each `{code, label}`. `code` is a closed enum (`SchemaChangeNextActionCode`): `refresh_schema`, `confirm_change`, `retry_later`, `review_conflicts`, `resolve_conflicts`, `apply_predecessors`, `apply_parent`, `wait_for_apply`, `install_extensions`, `request_editor_access`, `check_connection`, `fix_request`, `review_blocker`, `request_review`, `monitor_apply_status`, `fix_and_retry`, `preview_sql`. None of them names an apply mode; `label` is display text. |
| `current_schema_epoch` | integer or null | Server-side durable schema epoch. |
| `client_schema_epoch` | integer or null | Client-supplied epoch echoed back. |
| `migration_id` | UUID or null | Registered migration ID when routed through the migration registry. |
| `migration_version` | string or null | Migration version string. |
| `migration_label` | string or null | Migration label. |
| `projected_stale_schema_decision` | object or null | Projected staleness decision against pending migrations. |
| `projection_banner` | object or null | Pending projection summary for UI banners. |

### SchemaChangeRequestFields (common fields on all DDL request bodies)

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `dry_run` | boolean | No | `false` | Preview-only mode. Does not mutate the database. |
| `apply_mode` | string or null | No | `null` | `"now"`, `"pending"`, `"review_required"`, `"background"`, `"queued"`, or null. See Apply modes below. |
| `base_schema_epoch` | integer or null | No | `null` | Client-observed epoch for staleness detection. Must be >= 0. |
| `confirmed` | boolean | No | `false` | Set true when resubmitting with a confirmation token. |
| `confirm_token` | string or null | No | `null` | The `confirm_token` of the `CONFIRMATION_CHALLENGE` warning from the previous response. Single use, 10 minutes. |
| `save_as_migration` | boolean or null | No | `null` | Legacy compatibility. `true` maps to pending mode on every mutating route whose body accepts the field, so a pending migration is always created instead of the change running directly. |

#### Apply modes

Any explicit `apply_mode` registers the change as a migration. The mode decides what happens to it next:

| `apply_mode` | What happens | Response `status` |
| --- | --- | --- |
| `now` | The migration is registered and applied before the response returns. A change that needs confirmation is held until it is confirmed. | `applied`, or `blocked`, `failed` or `needs-review` when it cannot proceed |
| `pending` | The migration is registered and left pending. Nothing runs. Apply it later from the migration routes (`apply`, `apply-all`). | `pending` |
| `review_required` | The migration is registered and held for review (`code: REVIEW_REQUIRED`). It needs approval before it can be applied. | `needs-review` |
| `background` | The migration is registered and a worker applies it. It takes the connection's apply lock first. If the lock is free the response is `applying`; if another apply holds it, the change waits and the response is `queued` with `BACKGROUND_APPLY_DEFERRED`. If preflight fails it is `blocked`, and if the job cannot be queued it is `failed` with `BACKGROUND_APPLY_ENQUEUE_FAILED`. | `applying`, `queued`, `blocked` or `failed` |
| `queued` | The migration is registered and set aside for a person to apply later (it is marked `queued_for_manual_apply`). Nothing applies it automatically; it can be applied from the migration routes like a pending one. | `queued` |

`null` means no explicit request. The route then uses its default: `save_as_migration: true` becomes `pending`, `save_as_migration: false` runs the change directly, and policy routes can be forced to `review_required` when the server is configured to require review for policy changes. `dry_run: true` never registers anything, whatever the mode.

**An explicit `apply_mode` is never replaced.** The policy-route forcing above only fills a `null`. A change sent with `now` or `background` can still be held by governance when it is applied, and then answers `blocked` with an approval code (for example `INSUFFICIENT_APPROVAL_COUNT`). That happens when any of these holds, so the console can tell beforehand from the dry run's `risk_level` and the effective governance policy:

- the `risk_level` is in the effective policy's `review_required_risk_levels`;
- the change is a policy or row-level-security change and its `risk_level` is `security_sensitive` (always, whatever the policy says);
- it conflicts with pending migrations at `review_required` or `hard_block` severity.

**Which governance policy applies.** A schema-editor change carries no environment, so the registry applies the connection's policy, or the workspace policy when the connection has none. Read it with `GET /migrations/{connection_id}/governance-policy?include_effective=true` and **no** `environment_id`. Environment-scoped policies only apply to migrations that promotion stamps with an environment.

`pending` and `queued` behave the same on the server: both leave an ordinary unapplied migration, and `apply-all` includes it. They differ only in the response `status` and in the marker stored on the migration (`queued_apply.state = queued_for_manual_apply`), which nothing in the backend reads. Use `queued` when the UI wants to show the change as set aside rather than waiting.

### Error Response Shape (Permission Guard)

```json
{
  "detail": {
    "message": "CREATE TABLE requires write access, but role 'readonly_user' has read-only privileges on this database.",
    "code": "READ_ONLY_CONNECTION",
    "hint": "Connect with a role that has CREATE/ALTER/DROP privileges on the public schema to perform schema changes.",
    "current_role": "readonly_user",
    "missing_privileges": ["CREATE", "ALTER"]
  }
}
```

### Registry refusals (HTTP 200)

A change the registry will not apply is **not an HTTP error**. The response is `200` with a normal `SqlPreviewResponse` whose `status` is `blocked` (or `failed`, `needs-review`) and whose `code` says why. Tell refusals apart by `code`, not by HTTP status. The same code can be an HTTP error on another surface: `INVALID_ROLLBACK_SQL` is a `400` refusal when a migration is created or a query executes, and a `200` blocked result here — switch on the code, not the status.

| Code | Meaning | What to do |
| --- | --- | --- |
| `STALE_SCHEMA` | `base_schema_epoch` is older than the server's epoch. `current_schema_epoch` and `client_schema_epoch` say by how much. | Refresh the schema and retry. |
| `CONFIRMATION_REQUIRED` | The change needs confirmation. The token is in `warnings`. | Confirm, then resubmit with the token. |
| `CONFIRMATION_INVALID` | The token is wrong, expired, already used or for a different change. A new token is in `warnings`. | Resubmit with the new token. |
| `CONFIRMATION_UNAVAILABLE` | No token could be issued right now: the server's token store (Redis) is unreachable. There is no `Retry-After` and no suggested wait; it clears when the store is back. `next_actions` holds `retry_later`. | Offer a manual retry; do not retry automatically. |
| `REVIEW_REQUIRED` | The migration waits for configured risk review. | Request review. |
| `SCHEMA_CONFLICT_HARD_BLOCK`, `SCHEMA_CONFLICT_REVIEW_REQUIRED`, `CONFLICT_BLOCKED` | Conflicts with pending migrations. `conflicts` carries the report. | Resolve or review the conflicts. |
| `PENDING_PREDECESSORS`, `PARENT_NOT_APPLIED`, `APPLY_LOCK_CONTENTION` | Earlier migrations are unapplied, or another apply holds the lock. | Apply the earlier migrations, or wait. |
| `EXTENSION_PREREQUISITE_MISSING`, `EXTENSION_DEPENDENCY_MISSING` | A needed extension is not installed. | Install it first. |
| `VALIDATION_BLOCKED`, `EMPTY_SQL`, `AFFECTED_OBJECTS_REQUIRED`, `INVALID_EXTENSION_NAME` | The request cannot be registered as sent. | Fix the request. |
| `ROW_PRESENCE_REVIEW_REQUIRED`, `ROW_PRESENCE_UNSAFE_APPLY` | People are editing rows in an affected table. | Review, or wait. |
| `USER_PERMISSION_DENIED`, `INSUFFICIENT_PRIVILEGES`, `CONNECTION_NOT_FOUND` | The caller or the connection cannot apply it. | Check access. |
| `APPLY_FAILED`, `MIGRATION_CREATE_FAILED`, `BACKGROUND_APPLY_ENQUEUE_FAILED` | The apply or registration failed. `message` says why. | Fix and retry. |
| `INVALID_ROLLBACK_SQL` | The change's rollback SQL could never run (unparseable, transaction control, or non-transactional DDL mixed with other statements). Nothing was registered. The same code is a `400` refusal on the migrations-create and query-execute surfaces, where there is no preview result to carry it. | Fix the rollback SQL. |
| `ENUM_VALUE_DROP_UNSUPPORTED` | PostgreSQL has no safe enum value removal. Always `200`, never an error. | Use the replacement workflow. |

The full set is closed and published in OpenAPI as the `code` enum of `SqlPreviewResponse` (about 110 codes, including the migration governance codes such as `OUTSIDE_APPLY_WINDOW`, `BACKUP_REQUIRED` or `INSUFFICIENT_APPROVAL_COUNT`, and `EXTERNAL_DRIFT_*` when the live database changed underneath the migration). A client can switch on it exhaustively. The table above groups the ones a schema editor will meet; every code also comes with a `message` to show.

### Error responses (not 200)

These use the standard error envelope (`error`, `code`, `detail`, `request_id`), typed as `SchemaRefusalResponse` in OpenAPI on every write route.

| Code | HTTP Status | Meaning |
| --- | --- | --- |
| `INSUFFICIENT_ROLE` | 403 | The caller's workspace role is below editor. `detail` carries `required_role` and `current_role`; see [Role refusals](./teams.md#role-refusals). |
| `READ_ONLY_CONNECTION` | 403 | Connection role lacks write privileges. |
| `ACCESS_UNVERIFIED` | 403 | Write access has not been verified yet. Retryable. |
| `MIGRATION_REGISTRATION_REQUIRED` | 409 | A converted route was asked to mutate the database without registering a migration. `detail.status` is `blocked`. |
| `DIRECT_APPLY_NOT_ALLOWED` | 409 | A handler tried to apply DDL outside the registry and failed closed. `detail.status` is `blocked`. |
| `GRANTEE_ROLE_NOT_FOUND` | 400 | The grant or revoke names a role that does not exist on the connection. Offer the names from [`GET /{connection_id}/roles`](#get-connection_idroles) instead of free text. |
| `OPTIONS_MOVED_TO_BODY` | 400 | `DELETE` of a table or index was sent an option (`dry_run`, `schema_name`, `cascade`, `confirmed`, `confirm_token`, ...) in the query string. Nothing was attempted; resend it in the JSON body. |
| `BODY_PATH_MISMATCH` | 400 | A name in the body differs from the same name in the path: `table_name` or `column_name` on `PUT /tables/{table_name}/columns/{column_name}`, `constraint_name` on `PUT /constraints/fk/{constraint_name}`, `old_name` on `PATCH /constraints/fk/{constraint_name}/rename`. Nothing was attempted. |
| `PRIVILEGE_NOT_SUPPORTED` | 400 | A grant or revoke of `MAINTAIN` on a server older than PostgreSQL 17. |
| `EXTENSION_OWNED_OBJECT` | 409 | A structural change (rename or drop the table, add, alter or drop a column, create an index, add, alter, rename or drop a constraint, create, alter or drop a trigger) targets a table that belongs to an extension (`owning_extension` is set). PostgreSQL would allow it, but `ALTER EXTENSION UPDATE` or reinstalling the extension would silently undo it and `pg_dump` skips it. `detail.status` is `blocked`. Grants, row-level security, policies and comments on such a table are still allowed. |
| `HTTP_ERROR` | 400 | A validation message; read `error`. `detail` is null. |
| `USER_REQUIRED` | 401 | A user identity is required to register schema changes. |

---

## GET /column-types

Returns the column type catalog with smart defaults, extension requirements, and vector dimension presets.

**Frontend note:** the frontend does not call this endpoint. The console holds the catalog as a static constant (`COLUMN_TYPES`, kept in the console repo at `src/lib/domain/schema/column-types.ts`), copied from a snapshot of this response, and reads it with no network request. This endpoint documentation exists so the constant can be diffed by hand against the backend when the catalog changes; there is no automatic sync.

### Frontend intent

Backend reference only. If the backend catalog changes (new type added, extension requirement changed, smart defaults updated), update `COLUMN_TYPES` in the console's `src/lib/domain/schema/column-types.ts` by hand to match.

### Authentication

No authentication required. Static catalog with no database access (for direct backend calls; not applicable to the frontend, which no longer calls this endpoint).

### Request

No request body or parameters.

### Response

Status: `200`

```json
{
  "column_types": [
    {
      "type": "UUID",
      "name": "uuid",
      "requires_extension": null,
      "smart_defaults": [
        { "label": "Auto Generate (UUID4)", "value": "auto_uuid" },
        { "label": "Auto Generate (UUID7 — time-ordered)", "value": "auto_uuidv7" }
      ]
    },
    {
      "type": "VECTOR",
      "name": "vector",
      "requires_extension": "vector",
      "smart_defaults": [],
      "vector_dimension_presets": {
        "openai_small": 1536,
        "openai_large": 3072,
        "openai_ada": 1536,
        "cohere_v3": 1024,
        "gemini": 768,
        "nomic": 768,
        "clip": 512,
        "minilm": 384
      },
      "vector_dimensions_min": 1,
      "vector_dimensions_max": 16000,
      "note": "Requires pgvector extension and a vector_dimensions value. Use the dimension preset that matches your embedding model."
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `column_types` | array | List of supported column type definitions. |
| `column_types[].type` | string | Uppercase SQL type keyword, e.g. `"SMALLINT"`, `"DOUBLE PRECISION"`. |
| `column_types[].name` | string | Lowercase snake_case identifier, e.g. `"smallint"`, `"double_precision"`. Used by the frontend as the stable `pg_type` value for form state and matching. |
| `column_types[].requires_extension` | string \| null | Extension name required for this type (e.g. `"vector"`, `"postgis"`, `"citext"`, `"hstore"`, `"ltree"`), or `null` if none. |
| `column_types[].smart_defaults` | array | List of `{ label, value }` quick-pick default expressions for this type (e.g. `current_timestamp`, `gen_random_uuid` equivalents). Empty array if none apply. |
| `column_types[].vector_dimension_presets` | object | `vector` type only. Maps embedding-model name to its dimension count. |
| `column_types[].vector_dimensions_min` / `vector_dimensions_max` | number | `vector` type only. Valid range for a custom `vector_dimensions` value. |
| `column_types[].note` | string | Optional usage note, currently only present on `vector`. |

### Column type catalog

The full list of 60 types currently returned, by `name`:

`timetz`, `bit`, `varbit`, `jsonpath`, `xml`, `int4multirange`, `int8multirange`, `nummultirange`, `tsmultirange`, `tstzmultirange`, `datemultirange`, `smallint`, `integer`, `bigint`, `decimal`, `numeric`, `real`, `double_precision`, `serial`, `bigserial`, `smallserial`, `text`, `varchar`, `char`, `citext`, `boolean`, `date`, `time`, `timestamp`, `timestamptz`, `interval`, `uuid`, `json`, `jsonb`, `bytea`, `inet`, `cidr`, `macaddr`, `macaddr8`, `int4range`, `int8range`, `numrange`, `tsrange`, `tstzrange`, `daterange`, `tsvector`, `tsquery`, `money`, `point`, `line`, `lseg`, `box`, `path`, `polygon`, `circle`, `vector`, `geometry`, `geography`, `hstore`, `ltree`

Types requiring an extension: `citext` (citext), `vector` (vector), `geometry`/`geography` (postgis), `hstore` (hstore), `ltree` (ltree). All others require no extension.

### Smart defaults by type

Only the types below return non-empty `smart_defaults`. Every other type in the catalog returns `[]`. `value` is the stable key to send; `label` is display text.

| Types | `label` | `value` |
| --- | --- | --- |
| `smallint`, `integer`, `bigint`, `decimal`, `numeric` | Zero | `zero` |
| | One | `one` |
| `boolean` | True | `true` |
| | False | `false` |
| `date` | Today | `current_date` |
| `time`, `timetz` | Current Time | `current_time` |
| `timestamp`, `timestamptz` | Current Timestamp | `current_timestamp` |
| | Now (with timezone) | `now` |
| `uuid` | Auto Generate (UUID4) | `auto_uuid` |
| | UUID7 time-ordered option (label as in the example above) | `auto_uuidv7` |
| `jsonb` | Empty Object | `empty_object` |
| | Empty Array | `empty_array` |

The `vector` type is the only one with `vector_dimension_presets`, `vector_dimensions_min`, `vector_dimensions_max` and `note`; its values are in the example above.

### Backend behavior

- Returns a static, O(1) catalog. No database query.

### Frontend behavior

- Use to populate the type dropdown in column creation/alter forms.
- Use `name` (not `type`) as the `pg_type` form value — it's already lowercase and matches the casing convention used elsewhere for column data types.
- Show extension badges for types that require extensions (e.g. `vector`, `citext`, `geometry`, `geography`, `hstore`, `ltree`).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Catalog returned. |

---

## GET /index-methods

Returns the index method catalog with extension requirements and WITH options.

### Frontend intent

Call on bootstrap to populate the index method picker. Cache for session lifetime.

### Authentication

No authentication required. Static catalog with no database access.

### Request

No request body or parameters.

### Response

Status: `200`

```json
{
  "index_methods": [
    {
      "method": "btree",
      "requires_extension": null,
      "description": "Default B-tree index. Best for equality and range queries.",
      "with_options": []
    },
    {
      "method": "hash",
      "requires_extension": null,
      "description": "Hash index. Equality comparisons only.",
      "with_options": []
    },
    {
      "method": "gist",
      "requires_extension": null,
      "description": "Generalised Search Tree. Geometric, range, and full-text types.",
      "with_options": []
    },
    {
      "method": "gin",
      "requires_extension": null,
      "description": "Generalised Inverted Index. Best for JSONB, arrays, full-text.",
      "with_options": []
    },
    {
      "method": "spgist",
      "requires_extension": null,
      "description": "Space-partitioned GiST. IP ranges, geometric, text.",
      "with_options": []
    },
    {
      "method": "brin",
      "requires_extension": null,
      "description": "Block Range Index. Very large, naturally-ordered tables.",
      "with_options": []
    },
    {
      "method": "ivfflat",
      "requires_extension": "vector",
      "description": "Approximate nearest-neighbour via IVFFlat. Requires pgvector. Faster build, lower recall than HNSW.",
      "with_options": ["vector_lists"]
    },
    {
      "method": "hnsw",
      "requires_extension": "vector",
      "description": "Approximate nearest-neighbour via HNSW. Requires pgvector. Higher recall than IVFFlat, slower build.",
      "with_options": ["vector_m", "vector_ef_construction"]
    },
    {
      "method": "rum",
      "requires_extension": "rum",
      "description": "RUM index. Faster full-text search than GIN for phrase search and ranking queries.",
      "with_options": []
    },
    {
      "method": "bloom",
      "requires_extension": "bloom",
      "description": "Bloom filter index. Low-storage equality index across many columns. Ships with PostgreSQL as an extension.",
      "with_options": []
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `index_methods` | array | List of supported index method definitions. |
| `index_methods[].method` | string | Method key, e.g. `"btree"`, `"hnsw"`. This is the value to send as `index.method` in `POST /{connection_id}/indexes`. |
| `index_methods[].requires_extension` | string \| null | Extension name required for this method (e.g. `"vector"`, `"rum"`, `"bloom"`), or `null` for built-in methods. |
| `index_methods[].description` | string | One-line summary for the index-method picker UI. |
| `index_methods[].with_options` | array of strings | `IndexDefinition` field names this method accepts (currently only `vector_lists` for `ivfflat`, `vector_m` / `vector_ef_construction` for `hnsw`; empty array otherwise). These are the contractual `POST /{connection_id}/indexes` keys — flat fields on the `index` object, not a nested `with_options` object and not the short Postgres spellings (`lists`, `m`, `ef_construction`). The backend maps them to the Postgres `WITH` parameter names (`lists`, `m`, `ef_construction`) when generating SQL. |

### Backend behavior

- Returns a static, O(1) catalog. No database query.

### Frontend behavior

- Use to populate the index method dropdown and conditionally show WITH option fields.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Catalog returned. |

---

## GET /policy-capabilities

Machine-readable RLS/policy contract for the visual editor. Returns supported commands, modes, operators, operand kinds, safety limits, features, and route shapes.

### Frontend intent

Call on bootstrap before rendering any RLS/policy UI controls. The response tells the frontend exactly what the editor supports so it can render controls correctly.

### Authentication

No authentication required. Static contract with no database access.

### Request

No request body or parameters.

### Response

Status: `200`

```json
{
  "policy_commands": ["ALL", "SELECT", "INSERT", "UPDATE", "DELETE"],
  "policy_modes": ["PERMISSIVE", "RESTRICTIVE"],
  "expression_operators": ["=", "!=", "<", ">", "<=", ">=", "AND", "OR", "NOT", "IN", "IS NULL", "IS NOT NULL"],
  "operand_kinds": ["column", "literal", "auth_uid", "auth_jwt_claim", "current_user", "current_role"],
  "limits": {
    "max_expression_depth": 12,
    "jwt_claim_max_length": 128,
    "literal_string_max_length": 4096
  },
  "features": {
    "table_bundle_create": true,
    "rls_toggle": true,
    "policy_crud": true,
    "visual_metadata_round_trip": true,
    "save_as_migration": true,
    "dry_run_preview": true
  },
  "security_decreasing_operations_require_confirmation": [
    "DISABLE ROW LEVEL SECURITY",
    "NO FORCE ROW LEVEL SECURITY",
    "DROP POLICY"
  ],
  "routes": {
    "create_table_bundle": "POST /schema/{connection_id}/tables",
    "list_policies": "GET /schema/{connection_id}/tables/{table_name}/policies",
    "create_policy": "POST /schema/{connection_id}/tables/{table_name}/policies",
    "alter_policy": "PATCH /schema/{connection_id}/tables/{table_name}/policies/{policy_name}",
    "drop_policy": "DELETE /schema/{connection_id}/tables/{table_name}/policies/{policy_name}",
    "enable_rls": "POST /schema/{connection_id}/tables/{table_name}/rls/enable",
    "disable_rls": "POST /schema/{connection_id}/tables/{table_name}/rls/disable",
    "force_rls": "POST /schema/{connection_id}/tables/{table_name}/rls/force",
    "no_force_rls": "POST /schema/{connection_id}/tables/{table_name}/rls/no-force"
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `policy_commands` | array of strings | Supported policy commands (ALL, SELECT, INSERT, UPDATE, DELETE). |
| `policy_modes` | array of strings | Supported policy modes (PERMISSIVE, RESTRICTIVE). |
| `expression_operators` | array of strings | Operators available in policy expression AST. |
| `operand_kinds` | array of strings | Operand kinds for expression leaves: `column`, `literal`, `auth_uid`, `auth_jwt_claim`, `current_user`, `current_role`. |
| `limits` | object | Safety limits for expression depth and string lengths. |
| `features` | object | Feature flags for the visual editor. |
| `security_decreasing_operations_require_confirmation` | array of strings | Operations that use the confirmation flow. |
| `routes` | object | Route map for the visual editor. |

### Backend behavior

- Returns a static, O(1) contract. No database query.

### Frontend behavior

- Use `limits.max_expression_depth` to cap nested expression building.
- Use `operand_kinds` to populate expression operand pickers.
- Use `security_decreasing_operations_require_confirmation` to show confirmation dialogs before security-decreasing operations.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Contract returned. |

---

## GET /{connection_id}

Full schema snapshot including tables, enums, sequences, extensions, and pg_version. Uses the connection pool manager for multiplexed access.

### Frontend intent

Call to render a full schema overview. Do not poll this endpoint. Listen to `schema_changed` WebSocket events and debounce refetches by 250ms.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection to introspect. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema to introspect. |

### Response

Status: `200`

```json
{
  "database": "mydb",
  "pg_version": "PostgreSQL 16.1",
  "schemas": ["public"],
  "tables": [
    {
      "name": "users",
      "schema": "public",
      "kind": "table",
      "columns": [
        {
          "name": "id",
          "data_type": "uuid",
          "nullable": false,
          "default": "gen_random_uuid()",
          "is_primary_key": true
        }
      ],
      "primary_key": ["id"],
      "foreign_keys": [],
      "indexes": [],
      "unique_constraints": [],
      "check_constraints": [],
      "triggers": [],
      "triggers_known": true,
      "rls": {"enabled": false, "forced": false},
      "policies": [],
      "row_count_estimate": 15000,
      "comment": null,
      "view_definition": null,
      "owning_extension": null,
      "is_partitioned": false,
      "partition_of": null
    }
  ],
  "enums": [],
  "sequences": [],
  "extensions": [
    {"name": "plpgsql", "default_version": "1.0", "installed_version": "1.0", "comment": null}
  ],
  "unreadable_entities": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `database` | string | Database name. |
| `pg_version` | string | PostgreSQL version string. |
| `schemas` | array of strings | Schema names present in the database. |
| `tables` | array | Full `TableInfo` objects (same shape as `GET /{connection_id}/tables/{table_name}` minus epoch/projection keys, including `triggers`). `kind` is `"table"`, `"view"`, or `"materialized_view"`. |
| `enums` | array | Enum type objects with `name`, `schema`, and `values`. |
| `sequences` | array | Sequence objects. `start`, `increment`, `min_value` and `max_value` are digit strings here too, as on `GET /{connection_id}/sequences`. |
| `extensions` | array of objects | Installed/available extensions from `pg_available_extensions`: each has `name`, `default_version`, `installed_version`, `comment`. |
| `unreadable_entities` | array | Entities introspection could not read (`type` is `"schema"` or `"trigger"`, with `name` and `reason`). |

### Backend behavior

- Validates workspace membership.
- Fetches the decrypted connection URL.
- Runs full schema introspection via the pool manager.

### Frontend behavior

- Do not aggressively poll. Rely on WebSocket `schema_changed` events.
- Use the snapshot to populate the schema explorer sidebar.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Snapshot returned. |
| `401` | No workspace associated with the session. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/tables

Blueprint-only table list via pg_class. Returns names, kinds, and row estimates. No columns are included.

### Frontend intent

Call to render the sidebar table list. Do NOT call in a loop or fire per-table follow-up requests on initial load. Call `GET /{connection_id}/tables/{table_name}` only when the user explicitly clicks the expand arrow on a table. Do not poll. Listen to `schema_changed` WebSocket events and debounce by 250ms.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection to introspect. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

```json
{
  "tables": [
    {
      "name": "users",
      "schema": "public",
      "kind": "table",
      "row_count_estimate": 15000,
      "comment": null,
      "is_partitioned": false,
      "partition_of": null
    },
    {
      "name": "orders_2026",
      "schema": "public",
      "kind": "table",
      "row_count_estimate": 250000,
      "comment": null,
      "is_partitioned": false,
      "partition_of": { "schema": "public", "name": "orders" }
    }
  ],
  "total": 2,
  "pending_schema_changes": [],
  "projection_banner": {
    "contract": "pending_projection_banner.v1",
    "pending_count": 0,
    "affected_object_count": 0,
    "pending_head_migration": null,
    "projection_complete": true,
    "projection_confidence": "complete",
    "projection_completeness": {},
    "unsupported_sql_fragments": [],
    "high_risk_or_destructive": false,
    "destructive_migration_count": 0,
    "risk_levels": [],
    "validation_codes": [],
    "projected_schema_epoch_marker": null
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `tables` | array | Blueprint table objects with `name`, `schema`, `kind`, `row_count_estimate`, `comment`, `is_partitioned`, `partition_of`. `kind` is `"table"`, `"view"`, or `"materialized_view"` (never the raw `relkind` code). **Partitions:** a partitioned table and its partitions both have `kind: "table"`. `is_partitioned` is `true` on the partitioned table (the parent); `partition_of` is `{ "schema", "name" }` on a partition and `null` otherwise. A sub-partitioned table has both. Classic inheritance children are not partitions. There is no `partitioned_table` kind. `row_count_estimate` is an integer of zero or more, or `null` when PostgreSQL has no estimate (a table never vacuumed or analysed, reported by PostgreSQL as `-1`); it is never negative. |
| `total` | integer | Total table count. |
| `pending_schema_changes` | array | Pending migration summaries for the schema. |
| `projection_banner` | object | Pending projection impact summary for UI banners. |

### Backend behavior

- Single pg_class query, returns in under 5ms.
- Fetches pending schema changes, then the projection banner.

### Frontend behavior

- Render the sidebar fully collapsed. Do not show column count badges until the user expands a table.
- Show the `projection_banner` if `pending_count > 0`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Table list returned. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/schemas

List every real schema (namespace) in the target database. Single `pg_namespace` query with no table/column introspection — cheap enough to call whenever the schema switcher needs its options.

### Frontend intent

Call to populate the schema switcher dropdown.

### Authentication

Bearer token required. Read-only introspection: no owner/admin/editor role check.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection to introspect. |

No query parameters.

### Response

Status: `200`

```json
{
  "schemas": ["public", "information_schema", "pg_catalog"]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `schemas` | array of strings | Schema names, `public` first, then alphabetical. Excludes per-backend temp namespaces (`pg_temp_*`, `pg_toast_temp_*`). No `total`, pending changes, or projection banner (unlike `GET /{connection_id}/tables`). |

### Backend behavior

- Single `pg_namespace` query via the pool manager. No table/column introspection.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Schema list returned. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/tables/{table_name}

Full single-table detail including columns, indexes, foreign keys, check constraints, RLS status, policies with visual metadata, schema epochs, pending changes, and projection banner.

The response is the typed `TableDetailResponse` schema in OpenAPI, so generated clients get the column fields (`type_kind`, `base_type`, the `element_*` modifiers, `generated`, `identity`) as precise types. `type_kind` is the enum `base | domain | enum | composite | range | other` and is `null` when it could not be read. `pending_schema_changes` and `projection_banner` are free-form objects owned by the migrations domain. `is_partitioned` and `partition_of` have the same meaning as on the table list: a partitioned table and its partitions all have `kind: "table"`.

### Frontend intent

Call when the user expands a table in the sidebar or navigates to a table detail page.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | The table to introspect. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

```json
{
  "name": "orders",
  "columns": [
    {
      "name": "id",
      "data_type": "uuid",
      "nullable": false,
      "default": "gen_random_uuid()",
      "is_primary_key": true
    },
    {
      "name": "owner_id",
      "data_type": "uuid",
      "nullable": false,
      "default": null,
      "is_primary_key": false
    }
  ],
  "indexes": [],
  "foreign_keys": [],
  "check_constraints": [],
  "triggers": [],
  "triggers_known": true,
  "rls": {"enabled": true, "forced": false},
  "policies": [
    {
      "name": "orders_select_own",
      "command": "SELECT",
      "roles": ["authenticated"],
      "permissive": "PERMISSIVE",
      "using": "(owner_id = auth.uid())",
      "with_check": null,
      "source": "visual_editor",
      "editable_visual": true,
      "policy_ast": {},
      "metadata_sql_hash": null,
      "metadata_updated_at": null
    }
  ],
  "schema_epoch": 5,
  "object_schema_epochs": [
    {
      "schema_name": "public",
      "table_name": "orders",
      "object_type": "table",
      "object_name": "orders",
      "epoch": 3
    }
  ],
  "schema_epochs": {
    "schema_name": "public",
    "table_name": "orders",
    "schema_epoch": 5,
    "object_schema_epochs": [
      {
        "schema_name": "public",
        "table_name": "orders",
        "object_type": "table",
        "object_name": "orders",
        "epoch": 3
      }
    ]
  },
  "pending_schema_changes": [],
  "projection_banner": {},
  "projected_stale_schema_decision": {
    "contract": "projected_stale_schema_decision.v1",
    "current_schema_epoch": 5,
    "client_schema_epoch": null,
    "stale_relative_to_live": false,
    "valid_against_pending_projection": false,
    "projection_complete": true,
    "projection_confidence": "complete",
    "decision": "fresh_live_schema"
  }
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | Table name. |
| `columns` | array | Full column definitions. See [Column object](#column-object). |
| `display_column` | string \| null | Column foreign key dropdowns show for this table's rows, set via `PUT /tables/{connection_id}/display-columns`. |
| `indexes` | array | Index definitions. |
| `foreign_keys` | array | Foreign key definitions. |
| `check_constraints` | array | Check constraint definitions. |
| `triggers` | array | User-defined trigger objects: `name`, `timing` (`BEFORE`/`AFTER`/`INSTEAD OF`), `events`, `level` (`ROW` or `STATEMENT`), `when_expression` (the `WHEN` condition as PostgreSQL prints it, or `null`), `update_columns` (the `UPDATE OF` list in declared order; empty when any update fires it), `function_binding`, `enable_state` (`origin`, `disabled`, `replica`, `always`, or `null` for an unrecognized catalog code). |
| `triggers_known` | boolean | `true` when the trigger catalog was read for this table. When `false`, an empty `triggers` list means "unknown", not "no triggers". |
| `rls` | object | RLS status: `{"enabled": boolean, "forced": boolean}`. `forced` reflects `relforcerowsecurity` — whether RLS applies even to the table owner. |
| `policies` | array | RLS policies with flat visual-metadata fields: `source` (`"visual_editor"` \| `"database"`), `editable_visual` (boolean — use this, not a `round_trippable` key, to decide if the policy can be visually edited), `policy_ast` (object \| null), `metadata_sql_hash`, `metadata_updated_at`. There is no nested `visual_metadata` object. |
| `schema_epoch` | integer | Current schema epoch. |
| `object_schema_epochs` | array | Per-object epoch rows, each `{schema_name, table_name, object_type, object_name, epoch}`. |
| `schema_epochs` | object | Full epoch metadata: `{schema_name, table_name, schema_epoch, object_schema_epochs}` (same row shape as above). |
| `pending_schema_changes` | array | Pending migration summaries for this table. |
| `projection_banner` | object | Pending projection impact summary. |
| `projected_stale_schema_decision` | object | Staleness decision including projection context. |

#### Column object

| Field | Type | Notes |
| --- | --- | --- |
| `name` | string | Column name. |
| `data_type` | string | `format_type()` output with modifiers, e.g. `character varying(255)`, `numeric(10,2)`, `timestamp(3) with time zone`, `integer[]`. Enum and domain columns show the type name; types outside the search path are schema-qualified (`other.color`). |
| `nullable` | boolean | `false` when the column is `NOT NULL`. |
| `default` | string \| null | Default expression text, e.g. `'none'::text` or `nextval('t_id_seq'::regclass)`. Always `null` for identity and generated columns. |
| `is_primary_key` | boolean | Part of the primary key. |
| `type_kind` | `"base"` \| `"domain"` \| `"enum"` \| `"composite"` \| `"range"` \| `"other"` \| null | What kind of type the column holds, for choosing an editor without parsing `data_type`. For an array column it describes the element type (`is_array` is separate). `"other"` covers multiranges and pseudo-types. `null` means it could not be read; it is never guessed. |
| `base_type` | string \| null | The type the values are encoded as ([Value encoding](tables.md#value-encoding)). A domain column resolves through any chain of domains to its underlying base type, with modifiers (`character varying(50)`, `integer`). Every other column repeats its own type: `data_type`, or the element type for an array. `null` only when a domain's base could not be read. Enum and composite columns keep their qualified name. |
| `identity` | `"always"` \| `"by_default"` \| null | `GENERATED ALWAYS AS IDENTITY` or `GENERATED BY DEFAULT AS IDENTITY`. |
| `generated` | `"stored"` \| `"virtual"` \| null | `GENERATED ALWAYS AS (expr) STORED`, or `... VIRTUAL` (PostgreSQL 18). |
| `generation_expression` | string \| null | The `expr` of a generated column, e.g. `(x * 2)`. |
| `is_updatable` | boolean | `false` when a direct insert or update of this column cannot succeed: identity `always`, generated, or any column of a materialized view or a view Postgres cannot write through. Hide or disable these cells in row editors. |
| `character_maximum_length` | integer \| null | Declared length of `varchar(n)` / `char(n)` columns, and of domains over them. `null` for unbounded text and for array columns (see `element_character_maximum_length`). |
| `numeric_precision` | integer \| null | `information_schema` semantics: declared precision for `numeric(p,s)` (`null` when unconstrained); bit precision for integers (16, 32, 64) and floats (24, 53). `null` for array columns (see `element_numeric_precision`). |
| `numeric_scale` | integer \| null | Declared scale for `numeric(p,s)`; `0` for integers; `null` when unconstrained or not numeric. |
| `datetime_precision` | integer \| null | Fractional-second digits for `timestamp`, `timestamptz`, `time`, `timetz` and `interval` columns: the declared `(p)`, or `6` when undeclared. `null` for other types. Use it to format and validate input, e.g. `timestamp(3)` holds milliseconds. |
| `is_array` | boolean | `data_type` ends in `[]`. |
| `element_type` | string \| null | Element type of an array column, with its modifiers (`character varying(255)`, `numeric(10,2)`). |
| `element_character_maximum_length` | integer \| null | For an array column, the declared length of its `varchar(n)` / `char(n)` elements (a domain element resolves to its base type). `null` for non-array columns and for unbounded elements. |
| `element_numeric_precision` | integer \| null | For an array column, `numeric_precision` of its elements (`numeric(10,2)[]` gives `10`; `integer[]` gives `32`). `null` for non-array columns. |
| `element_numeric_scale` | integer \| null | For an array column, `numeric_scale` of its elements. `null` for non-array columns. |
| `element_datetime_precision` | integer \| null | For an array column, `datetime_precision` of its elements (`timestamp(3)[]` gives `3`). `null` for non-array columns. |
| `comment` | string \| null | Column comment. |

Example: a domain column and an array column.

```json
{
  "name": "qty",
  "data_type": "public.posint",
  "type_kind": "domain",
  "base_type": "integer",
  "is_array": false,
  "element_type": null,
  "character_maximum_length": null,
  "numeric_precision": 32,
  "numeric_scale": 0,
  "element_numeric_precision": null
}
```

```json
{
  "name": "prices",
  "data_type": "numeric(10,2)[]",
  "type_kind": "base",
  "base_type": "numeric(10,2)",
  "is_array": true,
  "element_type": "numeric(10,2)",
  "numeric_precision": null,
  "numeric_scale": null,
  "element_numeric_precision": 10,
  "element_numeric_scale": 2
}
```

### Backend behavior

- Introspects the table via the pool manager.
- Attaches visual policy metadata from the policy metadata store.
- Fetches epoch metadata, pending changes, and projection banner.

### Frontend behavior

- Use `schema_epochs` to track staleness for subsequent DDL operations.
- Show `pending_schema_changes` as a banner when non-empty.
- Use `projected_stale_schema_decision.decision` to warn users about stale state.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Table detail returned. |
| `401` | No workspace context. |
| `404` | Connection or table not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/schema-epochs

Current durable schema/table/object epochs for editor clients.

### Frontend intent

Call to fetch the current epoch before submitting DDL operations. Use the returned `schema_epoch` as `base_schema_epoch` in subsequent requests.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |
| `table_name` | string or null | No | — | Scope epochs to a specific table. |
| `base_schema_epoch` | integer or null | No | >= 0 | When provided, adds `projected_stale_schema_decision` to the response. |
| `series_id` | UUID or null | No | — | Filter projection to a specific migration series. |

### Response

Status: `200`

Without `base_schema_epoch`:

```json
{
  "schema_name": "public",
  "table_name": null,
  "schema_epoch": 5,
  "object_schema_epochs": []
}
```

With `base_schema_epoch`:

```json
{
  "schema_name": "public",
  "table_name": null,
  "schema_epoch": 5,
  "object_schema_epochs": [],
  "projected_stale_schema_decision": {
    "contract": "projected_stale_schema_decision.v1",
    "current_schema_epoch": 5,
    "client_schema_epoch": 4,
    "stale_relative_to_live": true,
    "valid_against_pending_projection": true,
    "projection_complete": true,
    "projection_confidence": "complete",
    "decision": "valid_against_pending_projection"
  }
}
```

### Backend behavior

- Fetches durable epoch metadata from the migration registry.
- When `base_schema_epoch` is provided, runs schema projection simulation to determine staleness.

### Frontend behavior

- Cache the `schema_epoch` and pass it as `base_schema_epoch` on DDL requests.
- Use `projected_stale_schema_decision.decision` to determine if the client schema is stale.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Epochs returned. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/pending-changes

Pending migration summaries for a schema, table, or object.

### Frontend intent

Call to render pending change banners on the schema explorer, table detail, or object-level views.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |
| `table_name` | string or null | No | — | Scope to a specific table. |
| `object_type` | enum or null | No | One of `schema`, `table`, `column`, `index`, `foreign_key`, `check_constraint`, `unique_constraint`, `primary_key`, `rls_state`, `policy`, `enum_type`, `extension`, `migration` | Object type filter. An unknown value is a `422`. Defaults to `table` when `table_name` is set, otherwise `schema`. |
| `object_name` | string or null | No | — | Object name filter. |

### Response

Status: `200`

```json
{
  "schema_name": "public",
  "table_name": "users",
  "object_type": "table",
  "object_name": "users",
  "pending": [
    {
      "migration_id": "abc-123",
      "version": "v2",
      "label": "Add column public.users.email",
      "risk_level": "safe",
      "affected_objects": [],
      "status": "pending",
      "source_domain": "schema",
      "source_action": "add_column",
      "conflicts": null,
      "conflict_severity": null,
      "conflict_options": [],
      "conflict_codes": []
    }
  ],
  "total": 1,
  "projection_banner": {}
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `schema_name` | string | Schema scope. |
| `table_name` | string or null | Table scope, if applicable. |
| `object_type` | enum | Resolved object type used for lookup (same values as the filter). |
| `object_name` | string | Resolved object name used for lookup. |
| `pending` | array | List of pending migration summaries. |
| `total` | integer | Count of pending changes. |
| `projection_banner` | object | Projection impact summary. |

### Backend behavior

- Queries the migration registry for pending migrations matching the object scope.
- Computes a projection banner via schema simulation.

### Frontend behavior

- Show pending change count and risk level badges on table/schema banners.
- Use `conflict_codes` to determine if pending changes are blocked.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Pending changes returned. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/projected

Live schema plus pending projected state for a migration series.

### Frontend intent

Call to show a diff view between the live schema and the projected state after all pending migrations are applied.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `series_id` | UUID or null | No | — | Filter to a specific migration series. |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

```json
{
  "contract": "projected_schema.v1",
  "live_state": {},
  "pending_projected_state": {},
  "projected_schema": {},
  "source_mappings": [],
  "unsupported_sql_fragments": [],
  "warnings": [],
  "simulation_errors": [],
  "validation_summary": {},
  "dependency_graph": {},
  "projection_complete": true,
  "projection_confidence": "complete",
  "projection_completeness": {},
  "unsupported_or_uncertain_state": false,
  "base_schema_epoch_used": 5,
  "base_schema_epoch": 5,
  "pending_head_migration_used": null,
  "projected_schema_epoch_marker": "base:5:tail:none",
  "ordered_migrations_included": []
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `contract` | string | Always `"projected_schema.v1"`. |
| `live_state` | object | Current live schema snapshot. |
| `pending_projected_state` | object or null | Schema state after pending migrations. |
| `projected_schema` | object | Full projected schema. |
| `projection_complete` | boolean | Whether all pending migrations could be simulated. |
| `projection_confidence` | string | `"complete"`: every pending migration was projected. `"partial"`: some could not be (an error, or the live-schema fallback). `"unsupported"`: some pending SQL uses statements the projector does not model. |
| `unsupported_or_uncertain_state` | boolean | True when projection is incomplete. |
| `ordered_migrations_included` | array | Migrations included in the projection. |

### Backend behavior

- Introspects the live schema.
- Runs projection simulation against all pending migrations.
- Merges live and projected state.

### Frontend behavior

- Use `live_state` and `pending_projected_state` to render a schema diff view.
- Show `unsupported_sql_fragments` as warnings when projection is incomplete.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Projected schema returned. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/tables/{table_name}/projected

Single table with pending projection applied.

### Frontend intent

Call to render a diff view for a single table showing live vs. projected state.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | The table to project. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `series_id` | UUID or null | No | — | Migration series filter. |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

Same shape as `GET /{connection_id}/projected` with `live_state` scoped to the single table and `pending_projected_state` containing the projected table state.

```json
{
  "contract": "projected_schema.v1",
  "live_state": {
    "name": "users",
    "schema": "public",
    "kind": "table",
    "columns": [
      {"name": "id", "data_type": "integer", "nullable": false},
      {"name": "email", "data_type": "text", "nullable": false}
    ]
  },
  "pending_projected_state": {
    "database": "mydb",
    "pg_version": "PostgreSQL 16.1",
    "schemas": [{"name": "public", "owner": null, "comment": null, "sources": []}],
    "enums": [],
    "extensions": [],
    "tables": [
      {
        "name": "users",
        "schema_name": "public",
        "kind": "table",
        "columns": [
          {"name": "id", "data_type": "integer", "nullable": false},
          {"name": "email", "data_type": "text", "nullable": false},
          {"name": "avatar_url", "data_type": "text", "nullable": true}
        ]
      }
    ]
  },
  "projection_complete": true,
  "projection_confidence": "complete",
  "projected_schema_epoch_marker": "base:5:tail:none"
}
```

### Backend behavior

- Introspects the full schema and the single table.
- Runs projection simulation filtered to the target table.

### Frontend behavior

- Render a before/after diff for the table.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Projected table returned. |
| `401` | No workspace context. |
| `404` | Connection or table not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/constraints

List all constraints in a schema, optionally filtered to one table.

### Frontend intent

Call to populate the constraints panel in the schema editor.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |
| `table_name` | string or null | No | — | Filter to a single table. |

### Response

Status: `200`

```json
{
  "constraints": [
    {
      "name": "users_pkey",
      "schema_name": "public",
      "table_name": "users",
      "type": "primary_key",
      "definition_sql": "PRIMARY KEY (id)",
      "columns": ["id"],
      "referred_schema": null,
      "referred_table": null,
      "referred_columns": null,
      "on_delete": null,
      "on_update": null,
      "deferrable": false,
      "deferred": false
    },
    {
      "name": "orders_owner_id_fkey",
      "schema_name": "public",
      "table_name": "orders",
      "type": "foreign_key",
      "definition_sql": "FOREIGN KEY (owner_id) REFERENCES users(id) ON DELETE CASCADE",
      "columns": ["owner_id"],
      "referred_schema": "public",
      "referred_table": "users",
      "referred_columns": ["id"],
      "on_delete": "CASCADE",
      "on_update": "NO ACTION",
      "deferrable": false,
      "deferred": false
    }
  ]
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `constraints` | array | List of constraint objects with full definitions. |
| `constraints[].type` | string | `primary_key`, `foreign_key`, `unique` or `check`. |
| `constraints[].definition_sql` | string | `pg_get_constraintdef` output. |
| `constraints[].columns` | array or null | The constrained columns. |
| `constraints[].referred_schema`, `referred_table`, `referred_columns` | string, string, array, or null | The referenced table of a foreign key; `null` for other types. |
| `constraints[].on_delete`, `on_update` | string or null | Referential actions of a foreign key; `null` for other types. |
| `constraints[].deferrable`, `deferred` | boolean or null | Whether the constraint is `DEFERRABLE`, and `INITIALLY DEFERRED`. |

### Backend behavior

- Queries pg_constraint via the pool manager.
- Returns FK, check, unique, and PK constraints.

### Frontend behavior

- Group constraints by type for display.
- Use `definition_sql` for tooltip/detail views.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Constraints returned. |
| `404` | Connection not found. |
| `500` | Introspection failed. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/constraints/{constraint_name}

Single constraint detail with definition SQL, column lists, and referential actions.

### Frontend intent

Call to render constraint detail view or edit form.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `constraint_name` | string | Yes | — | The constraint name. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |
| `table_name` | string or null | No | — | Scope to a specific table. |

### Response

Status: `200`

Returns a single constraint object (same shape as items in the list endpoint).

```json
{
  "name": "users_pkey",
  "schema_name": "public",
  "table_name": "users",
  "type": "primary_key",
  "definition_sql": "PRIMARY KEY (id)",
  "columns": ["id"],
  "referred_schema": null,
  "referred_table": null,
  "referred_columns": null,
  "on_delete": null,
  "on_update": null,
  "deferrable": false,
  "deferred": false
}
```

### Backend behavior

- Queries pg_constraint filtered by name.
- Returns 404 if the constraint is not found.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Constraint returned. |
| `404` | Constraint not found. |
| `500` | Introspection failed. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/sequences

List all sequences in a schema.

### Frontend intent

Call to populate the sequences panel in the schema editor.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

```json
{
  "sequences": [
    {
      "name": "users_id_seq",
      "schema_name": "public",
      "data_type": "bigint",
      "start": "1",
      "increment": "1",
      "min_value": "1",
      "max_value": "9223372036854775807",
      "cycle": false
    }
  ],
  "total": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `sequences` | array | List of sequence objects (`name`, `schema_name`, `data_type`, `start`, `increment`, `min_value`, `max_value`, `cycle`). Note `start`, not `start_value`. `start`, `increment`, `min_value` and `max_value` are **strings of digits** (`"9223372036854775807"`), because a `bigint` sequence's default maximum is past 2^53 and a browser rounds a JSON number there. Show them as text; do not `Number()` them. |
| `total` | integer | Total count. |

### Status Codes

| Code | When |
| --- | --- |
| `200` | Sequences returned. |
| `404` | Connection not found. |
| `500` | Introspection failed. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/sequences/{sequence_name}

Single sequence detail.

### Frontend intent

Call to render sequence detail or edit form.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `sequence_name` | string | Yes | — | The sequence name. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

Returns a single sequence object (same shape as items in the list endpoint).

```json
{
  "name": "users_id_seq",
  "schema_name": "public",
  "data_type": "bigint",
  "start": "1",
  "increment": "1",
  "min_value": "1",
  "max_value": "9223372036854775807",
  "cycle": false
}
```

### Status Codes

| Code | When |
| --- | --- |
| `200` | Sequence returned. |
| `404` | Sequence not found. |
| `500` | Introspection failed. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/enums

List all enums via pg_type. Fast (under 5ms).

### Frontend intent

Call to populate the enum type picker and enum management panel.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

```json
{
  "enums": [
    {
      "name": "order_status",
      "schema": "public",
      "values": ["pending", "confirmed", "shipped", "delivered"]
    }
  ],
  "total": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `enums` | array | List of enum type objects with name, schema, and values. |
| `total` | integer | Total count. |

### Backend behavior

- Targeted pg_type query. Does not call `introspect_database()`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Enums returned. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/tables/{table_name}/policies

List RLS policies for a table with visual metadata attached.

### Frontend intent

Call to render the RLS policy list on the table detail page.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | The table. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

```json
{
  "rls": {"enabled": true, "forced": false},
  "policies": [
    {
      "name": "orders_select_own",
      "command": "SELECT",
      "roles": ["authenticated"],
      "permissive": "PERMISSIVE",
      "using": "(owner_id = auth.uid())",
      "with_check": null,
      "source": "visual_editor",
      "editable_visual": true,
      "policy_ast": {
        "mode": "PERMISSIVE",
        "name": "orders_select_own",
        "command": "SELECT",
        "roles": ["authenticated"],
        "using": {
          "operator": "=",
          "left": {"kind": "column", "column": "owner_id"},
          "right": {"kind": "auth_uid"}
        },
        "with_check": null
      },
      "metadata_sql_hash": null,
      "metadata_updated_at": null
    }
  ],
  "total": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `rls` | object | RLS status: `{"enabled": boolean, "forced": boolean}`. `forced` reflects `relforcerowsecurity` — whether RLS applies even to the table owner (e.g. after `POST .../rls/force`). |
| `policies` | array | List of policies with flat visual-metadata fields (`source`, `editable_visual`, `policy_ast`, `metadata_sql_hash`, `metadata_updated_at`). There is no nested `visual_metadata` object. |
| `total` | integer | Policy count. |

### Backend behavior

- Introspects the table to get raw policies.
- Merges stored visual metadata from the policy metadata store.

### Frontend behavior

- Use `editable_visual` to determine if the policy can be visually edited.
- Show raw SQL view when `editable_visual` is false.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Policies returned. |
| `404` | Table not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## POST /{connection_id}/tables

Create a table with columns, PKs, FKs, indexes, check/unique constraints, and RLS policies in a single bundled operation.

### Frontend intent

Call when the user submits the "Create Table" form. Use `dry_run=true` first to preview the generated SQL, then submit with `dry_run=false` to execute. There is no limit on the number of tables: they live in your own database.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | — | Name of the new table. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `columns` | array of objects | No | `[]` | Column definitions. Each has `name`, `data_type`, `nullable`, `default`, `primary_key`. |
| `if_not_exists` | boolean | No | `false` | Add IF NOT EXISTS clause. |
| `composite_pk` | array of strings | No | `[]` | Composite primary key column names. |
| `indexes` | array of IndexDefinition | No | `[]` | Indexes to create. Cannot include `concurrently=true`. |
| `foreign_keys` | array of ForeignKeyDefinition | No | `[]` | Post-table FK constraints (separate ALTER TABLE statements). |
| `table_foreign_keys` | array of ForeignKeyDefinition | No | `[]` | Inline FK constraints emitted inside CREATE TABLE. |
| `check_constraints` | array of TableCheckConstraintDefinition | No | `[]` | Check constraints. |
| `unique_constraints` | array of UniqueConstraintDefinition | No | `[]` | Unique constraints. |
| `rls` | object or null | No | `null` | RLS configuration: `enabled` (bool), `forced` (bool), `policies` (array). |
| `migration_label` | string or null | No | `null` | Custom migration label (1-255 chars). |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| `save_as_migration` | boolean | No | `false` | Save as pending migration. Cannot combine with `dry_run`. |
| *SchemaChangeRequestFields* | — | — | — | See common fields above. |

```json
{
  "table_name": "orders",
  "schema_name": "public",
  "columns": [
    {"name": "id", "data_type": "UUID", "primary_key": true, "default": "gen_random_uuid()"},
    {"name": "owner_id", "data_type": "UUID", "nullable": false},
    {"name": "reference", "data_type": "TEXT", "nullable": false}
  ],
  "indexes": [
    {"name": "ix_orders_owner_id", "columns": ["owner_id"], "method": "btree"}
  ],
  "unique_constraints": [
    {"name": "uq_orders_reference", "columns": ["reference"]}
  ],
  "rls": {
    "enabled": true,
    "policies": [
      {
        "name": "orders_select_own",
        "command": "SELECT",
        "roles": ["authenticated"],
        "using": {
          "operator": "=",
          "left": {"kind": "column", "column": "owner_id"},
          "right": {"kind": "auth_uid"}
        }
      }
    ]
  },
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`.

```json
{
  "sql": [
    "CREATE TABLE \"public\".\"orders\" (\n  \"id\" UUID DEFAULT gen_random_uuid() PRIMARY KEY,\n  \"owner_id\" UUID NOT NULL,\n  \"reference\" TEXT NOT NULL\n);",
    "CREATE INDEX \"ix_orders_owner_id\" ON \"public\".\"orders\" USING btree (\"owner_id\");",
    "ALTER TABLE \"public\".\"orders\" ADD CONSTRAINT \"uq_orders_reference\" UNIQUE (\"reference\");",
    "ALTER TABLE \"public\".\"orders\" ENABLE ROW LEVEL SECURITY;",
    "CREATE POLICY \"orders_select_own\" ON \"public\".\"orders\" FOR SELECT TO authenticated USING (owner_id = auth.uid());"
  ],
  "status": null,
  "dry_run": true,
  "error": null,
  "extensions_required": [],
  "affected_objects": [
    {"type": "table", "schema_name": "public", "name": "orders", "operation": "create"},
    {"type": "column", "schema_name": "public", "table_name": "orders", "name": "id", "operation": "create"},
    {"type": "column", "schema_name": "public", "table_name": "orders", "name": "owner_id", "operation": "create"},
    {"type": "column", "schema_name": "public", "table_name": "orders", "name": "reference", "operation": "create"},
    {"type": "index", "schema_name": "public", "table_name": "orders", "name": "ix_orders_owner_id", "operation": "create"},
    {"type": "constraint", "schema_name": "public", "table_name": "orders", "name": "uq_orders_reference", "operation": "add_unique"},
    {"type": "rls", "schema_name": "public", "table_name": "orders", "name": "orders", "operation": "enable"},
    {"type": "policy", "schema_name": "public", "table_name": "orders", "name": "orders_select_own", "operation": "create"}
  ],
  "risk_level": "security_sensitive",
  "risk_reasons": [
    "Creates primary-key constraints for the new table.",
    "Creates integrity constraints for the new table.",
    "Creates indexes for the new table.",
    "Creates row-level security settings or policies for the new table."
  ]
}
```

### Backend behavior

- Enforces tier-based table quota (e.g. 20 tables for free tier). Returns 403 when exceeded.
- Validates columns, resolves smart defaults, checks extension requirements.
- Sandboxes default expressions with time/identity/state locks.
- Validates that concurrent indexes are not included in create-table bundles.
- Validates that `dry_run` and `save_as_migration` are not both true.
- Broadcasts `table_created` WebSocket event on success.
- Persists policy visual metadata on success.

### Frontend behavior

- Use `dry_run=true` to preview SQL before committing.
- Show `extensions_required` as a pre-requisite banner.
- On 403 table quota error, show tier upgrade prompt.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Table created or SQL previewed. |
| `400` | Invalid column definitions, expression validation failed, or concurrent index in bundle. |
| `403` | Read-only connection, or role refusal. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `409` | Migration registration required. |

### Error Codes

| Code | When |
| --- | --- |
| `READ_ONLY_CONNECTION` | Connection role lacks write privileges. |
| `ACCESS_UNVERIFIED` | Write access has not been verified yet. Retryable. |
| `MIGRATION_REGISTRATION_REQUIRED` | Direct mutation blocked. |

---

## PATCH /{connection_id}/tables/{table_name}/rename

Rename a table.

### Frontend intent

Call when the user renames a table from the table context menu.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Current table name. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `new_name` | string | Yes | — | New table name. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "new_name": "customer_orders",
  "schema_name": "public",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "normal"`.

### Backend behavior

- Generates `ALTER TABLE ... RENAME TO ...`.
- Broadcasts `table_renamed` WebSocket event on success.

### Frontend behavior

- On success, update the table name in the sidebar and navigate to the new table name.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Table renamed or SQL previewed. |
| `403` | Read-only connection. |
| `401` | No workspace context. |
| `400` | A refusal of the request: `GRANTEE_ROLE_NOT_FOUND`, `BODY_PATH_MISMATCH`, `OPTIONS_MOVED_TO_BODY`, `PRIVILEGE_NOT_SUPPORTED`, or `HTTP_ERROR` with the reason in `error`. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## DELETE /{connection_id}/tables/{table_name}

Drop a table. Uses the confirmation flow. Destructive.

### Frontend intent

Call when the user deletes a table. First call with `confirmed=false`: the response is `blocked` with `CONFIRMATION_REQUIRED` and a `CONFIRMATION_CHALLENGE` warning that carries the token. Show the SQL to the user for review. On confirmation, resubmit with `confirmed=true` and that token (see [Confirmation tokens](#migration-registration-and-confirmation)).

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Table to drop. |

There are no query parameters. The options go in a JSON body (optional; omit it for the defaults) so the confirmation token never appears in a URL, proxy log or access log. Any of these options sent in the query string is refused with `400` `OPTIONS_MOVED_TO_BODY` and nothing is attempted (they are never silently ignored, which would turn an old client's `?dry_run=true` into a real drop). Body: `application/json`, the [common fields](#schemachangerequestfields-common-fields-on-all-ddl-request-bodies) plus:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |
| `cascade` | boolean | No | Defaults to `false` | Drop dependent objects. |
| `dry_run` | boolean | No | Defaults to `false` | Preview-only mode. |
| `apply_mode` | string or null | No | — | Registry apply mode: `now`, `pending`, `review_required`, `background` or `queued`. See Apply modes under the common fields. |
| `base_schema_epoch` | integer or null | No | >= 0 | Client-observed epoch. |
| `confirmed` | boolean | No | Defaults to `false` | Set `true` when resubmitting with the token. |
| `confirm_token` | string or null | No | — | The `confirm_token` of the `CONFIRMATION_CHALLENGE` warning from the previous response. |

### Response

Status: `200`

`dry_run=true` preview:

```json
{
  "sql": ["DROP TABLE \"public\".\"orders\";"],
  "status": null,
  "dry_run": true,
  "error": null,
  "risk_level": "destructive",
  "risk_reasons": ["Drops a table and its data."]
}
```

With `dry_run=false`, the request is routed through the migration registry first: expect a registry-shaped `SqlPreviewResponse` (`status`, `code`, `migration_id`, `requires_confirmation` and the `CONFIRMATION_CHALLENGE` warning, `projected_stale_schema_decision`) rather than direct execution. Resubmit with `confirmed=true` and the returned confirmation token to complete the registry flow.

### Backend behavior

- Non-`dry_run` requests are intercepted by the migration registry before any direct execution path.
- Confirmation uses registry `confirmed`/`confirmation_token` semantics; a stale `base_schema_epoch` yields a registry `STALE_SCHEMA` outcome.
- Broadcasts `table_dropped` WebSocket event on success.

### Frontend behavior

- Preview with `dry_run=true`, then handle the registry response shape (`status`/`code`/`migration_id`) on `dry_run=false`.
- Show a destructive confirmation dialog with the SQL preview.
- On success, remove the table from the sidebar and navigate away.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Table dropped, preview returned, or registry confirmation requested. |
| `400` | Validation message (`HTTP_ERROR`), such as an invalid `base_schema_epoch`. A missing, expired or used token is not a `400`: it is `200` with `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`. |
| `403` | Read-only connection. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED`. A stale schema is `200` with `status: blocked` and `code: STALE_SCHEMA`, not a `409`. |

---

## POST /{connection_id}/columns

Add a column to an existing table.

### Frontend intent

Call when the user adds a column via the table editor. Use `dry_run=true` for preview.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | — | Target table. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `column` | object | Yes | — | Column definition: `name`, `data_type`, `nullable`, `default`, `primary_key`. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table_name": "users",
  "column": {
    "name": "email",
    "data_type": "TEXT",
    "nullable": false,
    "default": "'unknown@example.com'"
  },
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk is classified as:
- `safe` if the column is nullable or has a default.
- `risky` if NOT NULL without a default (existing rows may block migration).

### Backend behavior

- Validates and resolves smart defaults.
- Checks extension requirements.
- Sandboxes default expressions.
- Broadcasts `column_added` WebSocket event on success.

### Frontend behavior

- Show risk warning for NOT NULL columns without defaults on populated tables.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Column added or SQL previewed. |
| `400` | Invalid column definition or expression validation failed. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PATCH /{connection_id}/columns

Alter a column (type, nullable, default, rename). Generates multiple ALTER TABLE statements.

### Frontend intent

Call when the user modifies column properties via the column editor.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | — | Target table. |
| `column_name` | string | Yes | — | Current column name. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `new_name` | string or null | No | `null` | Rename the column. |
| `new_type` | string or null | No | `null` | Change the column type (e.g. `"VARCHAR(255)"`). |
| `set_nullable` | boolean or null | No | `null` | Set or remove NOT NULL. |
| `set_default` | string or null | No | `null` | Set a new default expression. |
| `drop_default` | boolean | No | `false` | Remove the existing default. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table_name": "users",
  "column_name": "email",
  "new_type": "VARCHAR(255)",
  "set_nullable": false,
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk classification uses database metadata sampling:
- `risky` for type changes that may require table rewrites.
- `destructive` for type narrowing when existing values exceed new bounds.
- `risky` for setting NOT NULL when existing rows may contain NULLs.

### Backend behavior

- Queries existing column metadata and data profiles to classify risk.
- Checks extension requirements for new types.
- Resolves smart defaults.
- Validates default expressions against the target type.
- Broadcasts `column_altered` WebSocket event on success.

### Frontend behavior

- Show risk level and reasons prominently when `risky` or `destructive`.
- Use `dry_run=true` first to get the risk assessment.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Column altered or SQL previewed. |
| `400` | Invalid type, expression, or extension not installed. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PUT /{connection_id}/tables/{table_name}/columns/{column_name}

Atomic alter column. All sub-commands are joined into a single ALTER TABLE block. If any sub-command fails, the entire block rolls back with no partial schema change.

### Frontend intent

Use instead of `PATCH /columns` when changing multiple properties (type + nullable + default) and you need guaranteed atomicity.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Target table. |
| `column_name` | string | Yes | — | Target column. |

Body: `application/json`

Same fields as `PATCH /{connection_id}/columns`. At least one change field must be provided. **`body.table_name` and `body.column_name` must exactly match the `table_name`/`column_name` path parameters** — the body still carries these fields because the request schema is shared with `PATCH /columns` (which has no path segments for them), but on this route they are validated against the URL and a mismatch is rejected with `400` before any other processing, rather than silently using one source over the other.

```json
{
  "table_name": "users",
  "column_name": "email",
  "new_type": "VARCHAR(255)",
  "set_nullable": false,
  "set_default": "'unknown@example.com'",
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Same risk classification as `PATCH /columns`.

### Backend behavior

- Generates a single `ALTER TABLE ... ALTER COLUMN ... , ALTER COLUMN ...` statement.
- Same validation, extension checks, and risk classification as `PATCH /columns`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Column altered atomically or SQL previewed. |
| `400` | No changes specified, invalid type, expression validation failed, or `body.table_name`/`body.column_name` don't match the path parameters. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## DELETE /{connection_id}/columns

Drop a column. Uses the confirmation flow. Destructive.

### Frontend intent

Call when the user deletes a column. Use the confirmation flow.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | — | Target table. |
| `column_name` | string | Yes | — | Column to drop. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `cascade` | boolean | No | `false` | Drop dependent objects. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| `confirmed` | boolean | No | `false` | Set `true` when resubmitting with the token. |
| `confirm_token` | string or null | No | `null` | The `confirm_token` of the `CONFIRMATION_CHALLENGE` warning from the previous response. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table_name": "users",
  "column_name": "legacy_field",
  "cascade": false,
  "confirmed": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "destructive"` and `risk_reasons: ["Drops a column and its data."`.

With `dry_run=false`, the request is routed through the migration registry first: expect a registry-shaped response (`status`, `code`, `migration_id`, `requires_confirmation` and the `CONFIRMATION_CHALLENGE` warning) rather than direct execution. Confirmation uses registry `confirmed`/confirmation-token semantics.

### Backend behavior

- Generates `ALTER TABLE ... DROP COLUMN ...`.
- Non-`dry_run` requests are intercepted by the migration registry before any direct execution path.
- Broadcasts `column_dropped` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Column dropped, preview returned, or registry confirmation requested. |
| `400` | Validation message (`HTTP_ERROR`), such as an invalid `base_schema_epoch`. A missing, expired or used token is not a `400`: it is `200` with `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`. |
| `403` | Read-only connection. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED`. A stale schema is `200` with `status: blocked` and `code: STALE_SCHEMA`, not a `409`. |
| `404` | Connection not found. |

---

## POST /{connection_id}/indexes

Create an index. Supports concurrent builds which are routed to background workers.

### Frontend intent

Call when the user creates an index. Use `concurrently=true` for non-blocking builds on production tables.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table_name` | string | Yes | — | Target table. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `index` | object | Yes | — | Index definition: `name`, `columns`, `method`, `unique`, `predicate`, `concurrently`, plus flat vector option fields `vector_lists` (ivfflat), `vector_m` / `vector_ef_construction` (hnsw). There is no nested `with_options` object and no `opclass` field. The contractual keys are the `vector_*` spellings advertised by `GET /index-methods` `with_options` — the short Postgres spellings (`lists`, `m`, `ef_construction`) are not accepted and are silently ignored. |
| `concurrently` | boolean | No | `false` | Build index concurrently (non-blocking). Routed to background when not dry_run. The only concurrency flag this route reads: leave `index.concurrently` unset or equal to it. `index.concurrently: true` with `concurrently: false` is refused with `422`. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table_name": "orders",
  "index": {
    "name": "ix_orders_created_at",
    "columns": ["created_at"],
    "method": "btree",
    "unique": false
  },
  "concurrently": false,
  "dry_run": true
}
```

Vector index example (contractual `vector_*` keys — flat on `index`):

```json
{
  "table_name": "documents",
  "index": {
    "name": "ix_documents_embedding",
    "columns": ["embedding"],
    "method": "hnsw",
    "vector_m": 16,
    "vector_ef_construction": 64
  },
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "normal"`.

### Backend behavior

- Validates extension requirements for vector indexes (HNSW, IVFFlat).
- Sandboxes partial index predicates.
- Concurrent builds with `dry_run=false` are routed to background workers via migration registry.
- Broadcasts `index_created` WebSocket event on success.

### Frontend behavior

- Show extension requirement banners for vector index methods.
- When `concurrently=true`, inform the user that the build runs in the background.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Index created or SQL previewed. |
| `400` | Invalid index definition or extension not installed. |
| `403` | Read-only connection. |
| `409` | Migration registration required for concurrent builds. |
| `404` | Connection not found. |

---

## DELETE /{connection_id}/indexes/{index_name}

Drop an index. Uses the confirmation flow. Risk classified by pg_stat usage data.

### Frontend intent

Call when the user deletes an index. The risk level depends on whether the index has recorded query usage.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `index_name` | string | Yes | — | Index to drop. |

There are no query parameters. The options go in a JSON body (optional; omit it for the defaults) so the confirmation token never appears in a URL, proxy log or access log. Any of these options sent in the query string is refused with `400` `OPTIONS_MOVED_TO_BODY` and nothing is attempted (they are never silently ignored, which would turn an old client's `?dry_run=true` into a real drop). Body: `application/json`, the [common fields](#schemachangerequestfields-common-fields-on-all-ddl-request-bodies) plus:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | Defaults to `false` | Preview-only mode. |
| `apply_mode` | string or null | No | — | Registry apply mode: `now`, `pending`, `review_required`, `background` or `queued`. See Apply modes under the common fields. |
| `base_schema_epoch` | integer or null | No | >= 0 | Client-observed epoch. |
| `confirmed` | boolean | No | Defaults to `false` | Set `true` when resubmitting with the token. |
| `confirm_token` | string or null | No | — | The `confirm_token` of the `CONFIRMATION_CHALLENGE` warning from the previous response. |

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk level:
- `normal` if the index has zero recorded scans.
- `risky` if the index has recorded query usage (includes scan count in risk_reasons).

```json
{
  "sql": ["DROP INDEX CONCURRENTLY IF EXISTS public.idx_users_email"],
  "status": "applied",
  "code": null,
  "dry_run": false,
  "error": null,
  "requires_confirmation": false,
  "message": "Execution successful.",
  "affected_objects": [
    {"type": "index", "schema_name": "public", "name": "idx_users_email", "operation": "drop"}
  ],
  "risk_level": "normal",
  "risk_reasons": []
}
```

### Backend behavior

- Queries pg_stat_all_indexes to check usage before dropping.
- Confirmation flow (see Confirmation tokens above).
- Broadcasts `index_dropped` WebSocket event on success.

### Frontend behavior

- Show usage-based risk warnings when `risk_level` is `risky`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Index dropped, preview returned, or confirmation requested. A missing, expired or used token is also a `200`, with `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`, never a `400`. |
| `403` | Read-only connection. |
| `400` | A refusal of the request: `GRANTEE_ROLE_NOT_FOUND`, `BODY_PATH_MISMATCH`, `OPTIONS_MOVED_TO_BODY`, `PRIVILEGE_NOT_SUPPORTED`, or `HTTP_ERROR` with the reason in `error`. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PATCH /{connection_id}/indexes/{index_name}/rename

Rename an index. Metadata-only, instant regardless of index size.

### Frontend intent

Call when the user renames an index.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `index_name` | string | Yes | — | Current index name. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `new_name` | string | Yes | — | New index name. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "new_name": "ix_orders_created_at_v2",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "safe"`.

### Backend behavior

- Generates `ALTER INDEX ... RENAME TO ...`.
- Broadcasts `index_renamed` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Index renamed or SQL previewed. |
| `400` | Invalid identifier. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/constraints/fk

Add a foreign key constraint.

### Frontend intent

Call when the user creates a FK relationship in the visual editor.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Source table. |
| `name` | string | Yes | — | Constraint name. |
| `columns` | array of strings | Yes | — | Source columns. |
| `ref_table` | string | Yes | — | Referenced table. |
| `ref_columns` | array of strings | Yes | — | Referenced columns. |
| `on_delete` | string | No | `"NO ACTION"` | Referential action: `NO ACTION`, `RESTRICT`, `CASCADE`, `SET NULL`, `SET DEFAULT`. |
| `on_update` | string | No | `"NO ACTION"` | Referential action. |
| `schema_name` | string | No | `"public"` | Source table schema. |
| `ref_schema` | string or null | No | `null` | Referenced table schema. Defaults to `schema_name` if null. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table": "orders",
  "name": "fk_orders_user_id",
  "columns": ["user_id"],
  "ref_table": "users",
  "ref_columns": ["id"],
  "on_delete": "CASCADE",
  "on_update": "NO ACTION",
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk:
- `risky` if the table is populated (existing rows must satisfy the constraint).
- `normal` otherwise.

### Backend behavior

- Generates `ALTER TABLE ... ADD CONSTRAINT ... FOREIGN KEY ...`.
- Broadcasts `fk_added` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | FK added or SQL previewed. |
| `400` | Invalid FK definition. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PUT /{connection_id}/constraints/fk/{constraint_name}

Alter a foreign key's referential actions by dropping and re-adding it in the same transaction. Always destructive.

### Frontend intent

Call when the user changes ON DELETE/ON UPDATE actions on an existing FK.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `constraint_name` | string | Yes | — | FK constraint to alter. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Source table. |
| `constraint_name` | string | Yes | — | Constraint name. Must equal the `{constraint_name}` path segment, or the answer is `400 BODY_PATH_MISMATCH` and nothing is attempted. |
| `columns` | array of strings | Yes | — | Source columns. |
| `ref_table` | string | Yes | — | Referenced table. |
| `ref_columns` | array of strings | Yes | — | Referenced columns. |
| `on_delete` | string | No | `"NO ACTION"` | New referential action. |
| `on_update` | string | No | `"NO ACTION"` | New referential action. |
| `schema_name` | string | No | `"public"` | Source table schema. |
| `ref_schema` | string or null | No | `null` | Referenced table schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table": "orders",
  "constraint_name": "fk_orders_user_id",
  "columns": ["user_id"],
  "ref_table": "users",
  "ref_columns": ["id"],
  "on_delete": "SET NULL",
  "on_update": "NO ACTION",
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "destructive"`. The `sql` array contains two statements: DROP + ADD.

### Backend behavior

- Generates a DROP CONSTRAINT + ADD CONSTRAINT pair.
- Always classified as destructive.
- Broadcasts `fk_modified` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | FK altered or SQL previewed. |
| `400` | Invalid FK definition, or `BODY_PATH_MISMATCH` when `constraint_name` differs from the path. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PATCH /{connection_id}/constraints/fk/{constraint_name}/rename

Rename an FK constraint. Uses PostgreSQL's native RENAME CONSTRAINT. Safe, non-destructive.

### Frontend intent

Call when the user renames a foreign key constraint.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `constraint_name` | string | Yes | — | Current constraint name. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Table owning the constraint. |
| `old_name` | string | Yes | — | Current name. Must equal the `{constraint_name}` path segment, or the answer is `400 BODY_PATH_MISMATCH` and nothing is attempted. |
| `new_name` | string | Yes | — | New name. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table": "orders",
  "old_name": "fk_orders_user_id",
  "new_name": "fk_orders_owner_id",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "safe"` and `risk_reasons: ["RENAME CONSTRAINT is a metadata-only operation with no data impact."]`.

### Backend behavior

- Generates `ALTER TABLE ... RENAME CONSTRAINT ... TO ...`.
- Broadcasts `fk_renamed` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | FK renamed or SQL previewed. |
| `400` | Invalid identifier, or `BODY_PATH_MISMATCH` when `old_name` differs from the path. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/constraints/check

Add a check constraint. Uses AST-based expression building, no raw SQL.

### Frontend intent

Call when the user creates a check constraint via the visual constraint editor.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Target table. |
| `name` | string | Yes | — | Constraint name. |
| `column_name` | string | Yes | — | Column the constraint applies to. |
| `constraint` | ColumnCheckConstraint | Yes | — | AST-based constraint definition (operator, value). |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table": "products",
  "name": "chk_products_price_positive",
  "column_name": "price",
  "constraint": {
    "operator": ">",
    "value": "0"
  },
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk: `risky` if the table is populated, `normal` otherwise.

### Backend behavior

- Generates `ALTER TABLE ... ADD CONSTRAINT ... CHECK (...)` from the AST.
- Broadcasts `check_constraint_added` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Check constraint added or SQL previewed. |
| `400` | Invalid constraint definition. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/constraints/unique

Add a unique constraint.

### Frontend intent

Call when the user creates a unique constraint via the visual editor.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Target table. |
| `name` | string | Yes | — | Constraint name. |
| `columns` | array of strings | Yes | — | Columns in the unique constraint. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table": "users",
  "name": "uq_users_email",
  "columns": ["email"],
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk: `risky` if the table is populated, `normal` otherwise.

### Backend behavior

- Generates `ALTER TABLE ... ADD CONSTRAINT ... UNIQUE (...)`.
- Broadcasts `unique_constraint_added` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Unique constraint added or SQL previewed. |
| `400` | Invalid constraint definition. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/constraints/pk

Add a primary key constraint.

### Frontend intent

Call when the user marks a column (or set of columns) as the primary key in the visual editor. There is no separate "drop primary key" endpoint — use `DELETE /{connection_id}/constraints/{constraint_name}` with the PK's constraint name (returned by the constraint list/get endpoints, labeled `"primary_key"`).

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Target table. |
| `name` | string | Yes | — | Constraint name. |
| `columns` | array of strings | Yes | — | Columns forming the primary key. Supports composite (multi-column) primary keys. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table": "order_items",
  "name": "pk_order_items",
  "columns": ["order_id", "product_id"],
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk: `risky` if the table is populated (existing rows must satisfy the constraint), `normal` otherwise.

### Backend behavior

- Generates `ALTER TABLE ... ADD CONSTRAINT ... PRIMARY KEY (...)`.
- A table can only have one primary key — PostgreSQL rejects the statement (surfaced as `error` in the response) if one already exists.
- Broadcasts `pk_added` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Primary key added or SQL previewed. |
| `400` | Invalid constraint definition. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## DELETE /{connection_id}/constraints/{constraint_name}

Drop any constraint (FK, check, unique, PK). Uses the confirmation flow.

### Frontend intent

Call when the user deletes a constraint. Use the confirmation flow.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `constraint_name` | string | Yes | — | Constraint to drop. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Table owning the constraint. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `cascade` | boolean | No | `false` | Drop dependent objects. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| `confirmed` | boolean | No | `false` | Set `true` when resubmitting with the token. |
| `confirm_token` | string or null | No | `null` | The `confirm_token` of the `CONFIRMATION_CHALLENGE` warning from the previous response. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "table": "orders",
  "cascade": false,
  "confirmed": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk classification depends on constraint type:
- `destructive` for PK/exclusion constraints or when CASCADE is used.
- `risky` for FK, unique, and check constraints.

### Backend behavior

- Queries pg_constraint to determine constraint type for risk classification.
- Confirmation flow (see Confirmation tokens above).
- Broadcasts `constraint_dropped` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Constraint dropped, preview returned, or confirmation requested. |
| `400` | Validation message (`HTTP_ERROR`), such as an invalid identifier or SQL mismatch. A missing, expired or used token is not a `400`: it is `200` with `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/sequences

Create a sequence.

### Frontend intent

Call when the user creates a sequence from the sequence management panel.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | — | Sequence name (1-63 chars). |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `data_type` | string | No | `"bigint"` | `smallint`, `integer` or `bigint` (enum `SequenceDataType`). The aliases `int2`, `int`, `int4` and `int8` are accepted in any case and stored as the full name; anything else is `422`. |
| `start_value` | integer or digit string | No | `1` | Initial value. Send a string for anything past 2^53. Outside -9223372036854775808 to 9223372036854775807 returns `422`. |
| `increment` | integer or digit string | No | `1` | Step value. Must be non-zero. |
| `min_value` | integer, digit string or null | No | `null` | Minimum value. Null = NO MINVALUE. |
| `max_value` | integer, digit string or null | No | `null` | Maximum value. Null = NO MAXVALUE. |
| `cycle` | boolean | No | `false` | Whether the sequence wraps around. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "name": "order_number_seq",
  "start_value": 1000,
  "increment": 1,
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "normal"`.

### Backend behavior

- Generates `CREATE SEQUENCE ...`.
- Broadcasts `sequence_created` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Sequence created or SQL previewed. |
| `400` | Invalid sequence definition. |
| `403` | Read-only connection. |
| `422` | Field validation failure (e.g. increment is zero). |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PATCH /{connection_id}/sequences/{sequence_name}

Alter a sequence (restart, increment, bounds, cycle). All options are optional.

### Frontend intent

Call when the user modifies sequence properties.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `sequence_name` | string | Yes | — | Sequence to alter. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `restart` | integer, digit string or null | No | `null` | RESTART WITH value. |
| `increment` | integer, digit string or null | No | `null` | New increment. |
| `min_value` | integer, digit string or null | No | `null` | New minimum. |
| `max_value` | integer, digit string or null | No | `null` | New maximum. |
| `cycle` | boolean or null | No | `null` | True = CYCLE, False = NO CYCLE, null = no change. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "restart": 5000,
  "increment": 10
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "normal"`.

### Backend behavior

- Generates `ALTER SEQUENCE ...`.
- PostgreSQL skips any null/omitted option.
- Broadcasts `sequence_altered` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Sequence altered or SQL previewed. |
| `403` | Read-only connection. |
| `400` | A refusal of the request: `GRANTEE_ROLE_NOT_FOUND`, `BODY_PATH_MISMATCH`, `OPTIONS_MOVED_TO_BODY`, `PRIVILEGE_NOT_SUPPORTED`, or `HTTP_ERROR` with the reason in `error`. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## DELETE /{connection_id}/sequences/{sequence_name}

Drop a sequence.

### Frontend intent

Call when the user deletes a sequence.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `sequence_name` | string | Yes | — | Sequence to drop. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `cascade` | boolean | No | `false` | Drop dependent objects. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "schema_name": "public",
  "cascade": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk: `destructive` if CASCADE, `normal` otherwise.

### Backend behavior

- Generates `DROP SEQUENCE ...`.
- Broadcasts `sequence_dropped` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Sequence dropped or SQL previewed. |
| `403` | Read-only connection. |
| `400` | A refusal of the request: `GRANTEE_ROLE_NOT_FOUND`, `BODY_PATH_MISMATCH`, `OPTIONS_MOVED_TO_BODY`, `PRIVILEGE_NOT_SUPPORTED`, or `HTTP_ERROR` with the reason in `error`. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/tables/{table_name}/rls/enable

Enable RLS on a table. Security-sensitive.

### Frontend intent

Call when the user enables RLS on a table from the security panel.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Target table. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| `save_as_migration` | boolean | No | `false` | Save as pending migration. |
| `migration_label` | string or null | No | `null` | Custom migration label (1-255 chars). |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "schema_name": "public",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "security_sensitive"`.

### Backend behavior

- Generates `ALTER TABLE ... ENABLE ROW LEVEL SECURITY`.
- Broadcasts `rls_enabled` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | RLS enabled or SQL previewed. |
| `400` | Invalid table name. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/tables/{table_name}/rls/disable

Disable RLS on a table. Security-decreasing. Uses the confirmation flow.

### Frontend intent

Call when the user disables RLS. This is a security-decreasing operation that requires confirmation.

### Authentication

Bearer token required.

### Request

Same as `POST .../rls/enable`.

```json
{
  "schema_name": "public",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "security_sensitive"`. Uses the confirmation flow.

```json
{
  "sql": ["ALTER TABLE public.users DISABLE ROW LEVEL SECURITY"],
  "status": "blocked",
  "code": "CONFIRMATION_REQUIRED",
  "dry_run": false,
  "error": null,
  "requires_confirmation": true,
  "message": "Confirmation is required before this schema change can be applied.",
  "affected_objects": [
    {"type": "table", "schema_name": "public", "name": "users", "operation": "alter"}
  ],
  "risk_level": "security_sensitive",
  "risk_reasons": ["Disabling row level security allows all roles to bypass security policies."],
  "warnings": [
    {
      "code": "CONFIRMATION_CHALLENGE",
      "confirm_token": "Xq3v...single-use-token",
      "expires_in_seconds": 600
    }
  ]
}
```

### Backend behavior

- Generates `ALTER TABLE ... DISABLE ROW LEVEL SECURITY`.
- Requires confirmation (security-decreasing).
- Broadcasts `rls_disabled` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | RLS disabled, preview returned, or confirmation requested. A missing, expired or used token is also a `200`, with `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`, never a `400`. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `400` | A refusal of the request: `GRANTEE_ROLE_NOT_FOUND`, `BODY_PATH_MISMATCH`, `OPTIONS_MOVED_TO_BODY`, `PRIVILEGE_NOT_SUPPORTED`, or `HTTP_ERROR` with the reason in `error`. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/tables/{table_name}/rls/force

Force RLS for table owners. Security-sensitive.

### Frontend intent

Call when the user enables forced RLS so that even the table owner is subject to policies.

### Authentication

Bearer token required.

### Request

Same as `POST .../rls/enable`.

```json
{
  "schema_name": "public",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "security_sensitive"`.

```json
{
  "sql": ["ALTER TABLE public.users FORCE ROW LEVEL SECURITY"],
  "status": "applied",
  "code": null,
  "dry_run": false,
  "error": null,
  "requires_confirmation": false,
  "message": "Execution successful.",
  "affected_objects": [
    {"type": "table", "schema_name": "public", "name": "users", "operation": "alter"}
  ],
  "risk_level": "security_sensitive",
  "risk_reasons": ["Forcing RLS subjects table owners to table security policies."]
}
```

### Backend behavior

- Generates `ALTER TABLE ... FORCE ROW LEVEL SECURITY`.
- Broadcasts `rls_forced` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | RLS forced or SQL previewed. |
| `400` | Invalid table name. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/tables/{table_name}/rls/no-force

Stop forcing RLS for table owners. Security-decreasing. Uses the confirmation flow.

### Frontend intent

Call when the user disables forced RLS. Requires confirmation.

### Authentication

Bearer token required.

### Request

Same as `POST .../rls/enable`.

```json
{
  "schema_name": "public",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "security_sensitive"`. Uses the confirmation flow.

```json
{
  "sql": ["ALTER TABLE public.users NO FORCE ROW LEVEL SECURITY"],
  "status": "blocked",
  "code": "CONFIRMATION_REQUIRED",
  "dry_run": false,
  "error": null,
  "requires_confirmation": true,
  "message": "Confirmation is required before this schema change can be applied.",
  "affected_objects": [
    {"type": "table", "schema_name": "public", "name": "users", "operation": "alter"}
  ],
  "risk_level": "security_sensitive",
  "risk_reasons": ["Removing forced RLS allows table owners to bypass policies."],
  "warnings": [
    {
      "code": "CONFIRMATION_CHALLENGE",
      "confirm_token": "Xq3v...single-use-token",
      "expires_in_seconds": 600
    }
  ]
}
```

### Backend behavior

- Generates `ALTER TABLE ... NO FORCE ROW LEVEL SECURITY`.
- Requires confirmation (security-decreasing).
- Broadcasts `rls_no_force` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | No-force applied, preview returned, or confirmation requested. A missing, expired or used token is also a `200`, with `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`, never a `400`. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `400` | A refusal of the request: `GRANTEE_ROLE_NOT_FOUND`, `BODY_PATH_MISMATCH`, `OPTIONS_MOVED_TO_BODY`, `PRIVILEGE_NOT_SUPPORTED`, or `HTTP_ERROR` with the reason in `error`. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/tables/{table_name}/policies

Create an RLS policy from a bounded AST. No raw SQL accepted.

### Frontend intent

Call when the user creates a new policy from the visual policy editor.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Target table. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `policy` | PolicyDefinition | Yes | — | Policy AST with `name`, `command` (default `"ALL"`), `mode` (default `"PERMISSIVE"`), `roles` (default `[]`), `using`, `with_check`. `using`/`with_check` are expression-AST objects, never raw SQL strings. Per-command rules (`400` on violation): `SELECT`/`DELETE` require `using`, forbid `with_check`; `INSERT` requires `with_check`, forbids `using`; `UPDATE`/`ALL` require at least one of the two. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| `save_as_migration` | boolean | No | `false` | Save as pending migration. |
| `migration_label` | string or null | No | `null` | Custom migration label (1-255 chars). |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "schema_name": "public",
  "policy": {
    "name": "orders_insert_own",
    "command": "INSERT",
    "roles": ["authenticated"],
    "with_check": {
      "operator": "=",
      "left": {"kind": "column", "column": "owner_id"},
      "right": {"kind": "auth_uid"}
    }
  },
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "security_sensitive"`.

### Backend behavior

- Generates `CREATE POLICY ...` from the AST.
- Persists visual policy metadata for round-trip editing.
- Broadcasts `policy_created` WebSocket event on success.

### Frontend behavior

- Use `dry_run=true` to preview the generated policy SQL.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Policy created or SQL previewed. |
| `400` | Invalid policy definition (including per-command `using`/`with_check` rule violations). |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PATCH /{connection_id}/tables/{table_name}/policies/{policy_name}

Alter an existing RLS policy. Supports renaming, changing roles, USING expression, and WITH CHECK expression.

### Frontend intent

Call when the user edits a policy from the visual policy editor.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Target table. |
| `policy_name` | string | Yes | — | Policy to alter. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `new_name` | string or null | No | `null` | Rename the policy. Min 1 char. |
| `roles` | array of strings or null | No | `null` | New role list. |
| `using` | PolicyExpression or null | No | `null` | New USING expression AST. |
| `with_check` | PolicyExpression or null | No | `null` | New WITH CHECK expression AST. |
| `current_policy_ast` | PolicyDefinition or null | No | `null` | Current policy AST for metadata when stored metadata is unavailable. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| `save_as_migration` | boolean | No | `false` | Save as pending migration. |
| `migration_label` | string or null | No | `null` | Custom migration label (1-255 chars). |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "schema_name": "public",
  "roles": ["authenticated"],
  "using": {
    "operator": "=",
    "left": {"kind": "column", "column": "owner_id"},
    "right": {"kind": "auth_uid"}
  },
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "security_sensitive"`. May return 1 or 2 SQL statements (rename + alter).

### Backend behavior

- If `new_name` is provided, generates a RENAME followed by ALTER POLICY.
- Updates visual policy metadata on success.
- Broadcasts `policy_altered` WebSocket event on success.

### Frontend behavior

- At least one change field must be provided (`new_name`, `roles`, `using`, or `with_check`).

### Status Codes

| Code | When |
| --- | --- |
| `200` | Policy altered or SQL previewed. |
| `400` | No changes provided, or invalid expression. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## DELETE /{connection_id}/tables/{table_name}/policies/{policy_name}

Drop an RLS policy. Security-decreasing. Uses the confirmation flow.

### Frontend intent

Call when the user deletes a policy. Requires confirmation.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Target table. |
| `policy_name` | string | Yes | — | Policy to drop. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `current_policy_ast` | PolicyDefinition or null | No | `null` | Current policy AST for metadata preservation. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| `save_as_migration` | boolean | No | `false` | Save as pending migration. |
| `migration_label` | string or null | No | `null` | Custom migration label (1-255 chars). |
| `confirmed` | boolean | No | `false` | Set `true` when resubmitting with the token. |
| `confirm_token` | string or null | No | `null` | The `confirm_token` of the `CONFIRMATION_CHALLENGE` warning from the previous response. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "schema_name": "public",
  "confirmed": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "security_sensitive"`. Uses the confirmation flow.

### Backend behavior

- Generates `DROP POLICY ...`.
- Deletes visual policy metadata on confirmed execution.
- Broadcasts `policy_dropped` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Policy dropped, preview returned, or confirmation requested. |
| `400` | Validation message (`HTTP_ERROR`), such as an invalid identifier or SQL mismatch. A missing, expired or used token is not a `400`: it is `200` with `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/enums

Create an enum type.

### Frontend intent

Call when the user creates a new enum type from the enum management panel.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | — | Enum type name. |
| `values` | array of strings | Yes | — | Initial enum values. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "name": "order_status",
  "values": ["pending", "confirmed", "shipped", "delivered"],
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "normal"`.

### Backend behavior

- Generates `CREATE TYPE ... AS ENUM (...)`.
- Broadcasts `enum_created` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Enum created or SQL previewed. |
| `400` | Invalid enum definition. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /{connection_id}/enums/{enum_name}/values

Add a value to an enum type with optional positioning.

### Frontend intent

Call when the user adds a value to an existing enum.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `enum_name` | string | Yes | — | Target enum type. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `value` | string | Yes | — | New enum value. |
| `after` | string or null | No | `null` | Insert after this existing value. Mutually exclusive with `before` (`400` if both are set). |
| `before` | string or null | No | `null` | Insert before this existing value. Mutually exclusive with `after`. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "value": "cancelled",
  "after": "delivered",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "normal"`.

### Backend behavior

- Generates `ALTER TYPE ... ADD VALUE ... [AFTER|BEFORE] ...`.
- Broadcasts `enum_value_added` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Enum value added or SQL previewed. |
| `400` | Invalid enum definition. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PATCH /{connection_id}/enums/{enum_name}/values

Rename an enum value. Risky -- may break dependent application logic.

### Frontend intent

Call when the user renames an existing enum value. Show a risk warning.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `enum_name` | string | Yes | — | Target enum type. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `old_value` | string | Yes | — | Current enum value. |
| `new_value` | string | Yes | — | New enum value. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "old_value": "shipped",
  "new_value": "dispatched",
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "risky"` and `risk_reasons: ["Renames an enum value and can break dependent application logic or stored data assumptions."]`.

### Backend behavior

- Generates `ALTER TYPE ... RENAME VALUE ... TO ...`.
- Broadcasts `enum_value_renamed` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Enum value renamed or SQL previewed. |
| `400` | Invalid enum definition. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## DELETE /{connection_id}/enums/{enum_name}/values/{value}

Drop an enum value. BLOCKED by design. Always returns `200` with `status: "blocked"` and `code: ENUM_VALUE_DROP_UNSUPPORTED` in the body (never an HTTP error).

### Frontend intent

Show a disabled "Delete" button or informational message explaining that enum values cannot be dropped directly. Direct the user to create a manual replacement/backfill migration.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `enum_name` | string | Yes | — | Target enum type. |
| `value` | string | Yes | — | Enum value to drop. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200` (once `connection_id` is validated — returns successfully but with `status: "blocked"`) or `404` (see Status Codes)

```json
{
  "sql": [],
  "status": "blocked",
  "code": "ENUM_VALUE_DROP_UNSUPPORTED",
  "dry_run": true,
  "error": "PostgreSQL does not support a simple, safe DROP VALUE operation for enum labels. Use a reviewed enum replacement/backfill migration instead.",
  "message": "Dropping enum values is intentionally unsupported by the visual editor because it requires a product-specific replacement workflow rather than direct DDL.",
  "affected_objects": [
    {"type": "enum_value", "schema_name": "public", "name": "order_status.cancelled", "operation": "drop"}
  ],
  "risk_level": "destructive",
  "risk_reasons": [
    "Removing an enum label requires rewriting or replacing dependent values and may invalidate stored rows or application assumptions."
  ],
  "warnings": [
    {
      "code": "ENUM_VALUE_DROP_REQUIRES_REPLACEMENT_WORKFLOW",
      "message": "Create a manual reviewed migration to replace/backfill enum values before dropping or replacing the type."
    }
  ]
}
```

### Backend behavior

- Validates `connection_id` belongs to the caller's workspace first, same as every other endpoint in this domain — returns `404` for a missing or foreign connection.
- Otherwise always returns the blocked response. No SQL is generated or executed.

### Frontend behavior

- Show the warning message and direct users to the migrations panel.
- The "Delete" action on enum values should be visually disabled or show the explanation.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Connection is valid and belongs to the caller's workspace. Response body contains `status: "blocked"`. |
| `404` | `connection_id` not found or not in this workspace. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

### Error Codes

| Code | When |
| --- | --- |
| `ENUM_VALUE_DROP_UNSUPPORTED` | Always. |

---

## DELETE /{connection_id}/enums/{enum_name}

Drop an enum type. Destructive. Uses the confirmation flow.

### Frontend intent

Call when the user deletes an enum type. Requires confirmation.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `enum_name` | string | Yes | — | Enum to drop. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `cascade` | boolean | No | `false` | Drop dependent objects. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| `confirmed` | boolean | No | `false` | Set `true` when resubmitting with the token. |
| `confirm_token` | string or null | No | `null` | The `confirm_token` of the `CONFIRMATION_CHALLENGE` warning from the previous response. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "schema_name": "public",
  "cascade": false,
  "confirmed": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "destructive"` and `risk_reasons: ["Drops an enum type and may invalidate dependent table columns or application code."]`. Uses the confirmation flow.

### Backend behavior

- Generates `DROP TYPE ...`.
- Confirmation flow (see Confirmation tokens above).
- Broadcasts `enum_dropped` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Enum dropped, preview returned, or confirmation requested. |
| `400` | Validation message (`HTTP_ERROR`), such as an invalid identifier or SQL mismatch. A missing, expired or used token is not a `400`: it is `200` with `CONFIRMATION_REQUIRED` or `CONFIRMATION_INVALID`. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PUT /{connection_id}/tables/{table_name}/comment

Set or clear a table comment. Safe, metadata-only operation.

### Frontend intent

Call when the user edits the table description/comment field.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Target table. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `comment` | string or null | No | `null` | Comment text. Null or empty string clears the comment. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "comment": "Core orders table for the e-commerce platform.",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "safe"`.

### Backend behavior

- Generates `COMMENT ON TABLE ... IS '...'` or `COMMENT ON TABLE ... IS NULL`.
- Broadcasts `table_comment_set` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Comment set or SQL previewed. |
| `400` | Invalid table name. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## PUT /{connection_id}/tables/{table_name}/columns/{column_name}/comment

Set or clear a column comment. Safe, metadata-only operation.

### Frontend intent

Call when the user edits a column description/comment field.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | Target table. |
| `column_name` | string | Yes | — | Target column. |

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `comment` | string or null | No | `null` | Comment text. Null or empty string clears the comment. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. |

```json
{
  "comment": "Unique email address for user authentication.",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "safe"`.

### Backend behavior

- Generates `COMMENT ON COLUMN ... IS '...'` or `COMMENT ON COLUMN ... IS NULL`.
- Broadcasts `column_comment_set` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Comment set or SQL previewed. |
| `400` | Invalid table or column name. |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## POST /diff

Start an asynchronous schema diff between two connections. Returns a job_id for polling. Rate-limited to a flat 5/minute for every workspace regardless of billing tier.

**Direction.** `result.sql` changes the source connection so that it matches the target. To get a script for "Save as migration" on a connection, send that connection as `source_connection_id`.

### Frontend intent

Call when the user clicks "Compare" between two connections. On 202, start polling `GET /diff/{job_id}/status`. On 429, freeze the Compare button and show a rate limit / upgrade prompt for explorer/team tier users.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `source_connection_id` | UUID | Yes | — | Source connection for diff: the one `result.sql` changes. |
| `target_connection_id` | UUID | Yes | — | Target connection for diff. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema to compare. |

```json
{
  "source_connection_id": "aaa-111-...",
  "target_connection_id": "bbb-222-...",
  "schema_name": "public"
}
```

### Response

Status: `202`

```json
{
  "job_id": "ccc-333-...",
  "status": "PENDING",
  "result": null,
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `job_id` | string | Job ID for status polling. |
| `status` | string | `"PENDING"`, `"PROCESSING"`, `"COMPLETED"`, `"TIMEOUT"`, or `"FAILED"` (uppercase). |
| `result` | object or null | When completed, a diff result: `source_label`, `target_label`, `changes` (schema-change objects), `sql` (the combined script, ready for "Save as migration"), `has_destructive_changes`, `summary` and `diff_source` (`live`). The same shape as `POST /schema/{connection_id}/diff` and as the diff-against-SQL and diff-against-backup jobs. |
| `error` | string or null | Error message when failed. |

### Backend behavior

- Validates both connection IDs belong to the workspace.
- Stores job state in Redis (1-hour TTL), tagged internally with the requesting workspace so `GET /diff/{job_id}/status` can only be read back by that same workspace.
- Dispatches the diff to a background worker, with the workspace's plan `query_timeout_seconds` as its limit: migra gets that long on both databases and in total, and a diff past it ends as `TIMEOUT`.
- Every job runs on the default queue. A dedicated queue for Business and Enterprise is planned but not wired: no worker consumes it.
- Rate limit: flat `5/minute` for every workspace regardless of billing tier. The previous dynamic per-tier rate limit (business/enterprise = 60/minute, team = 20/minute) was removed — this is a deliberate accepted regression for business/enterprise users on this endpoint.

### Frontend behavior

- On 202, poll `GET /diff/{job_id}/status` for completion.
- On 429, freeze the Compare button and show an upgrade prompt — all workspaces now share the same 5/minute floor.
- Do not spam this endpoint for status checks.

### Status Codes

| Code | When |
| --- | --- |
| `202` | Diff job queued. |
| `401` | No workspace context. |
| `404` | Connection not found. |
| `429` | Rate limit exceeded. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /diff/{job_id}/status

Poll the status of an async diff job.

### Frontend intent

Poll this endpoint on a reasonable interval (e.g. every 2-3 seconds) after receiving a job_id from `POST /diff`. Stop polling when `status` is `"COMPLETED"`, `"FAILED"`, or `"TIMEOUT"`.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `job_id` | string | Yes | — | Job ID from `POST /diff`. |

### Response

Status: `200`

```json
{
  "job_id": "ccc-333-...",
  "status": "COMPLETED",
  "result": {
    "source_label": "source",
    "target_label": "target",
    "changes": [
      {
        "kind": "column_added",
        "object_type": "column",
        "object_name": "avatar_url",
        "table_name": "users",
        "detail": "Column avatar_url added to users.",
        "is_destructive": false,
        "sql": "ALTER TABLE \"public\".\"users\" ADD COLUMN \"avatar_url\" TEXT;"
      }
    ],
    "sql": "ALTER TABLE \"public\".\"users\" ADD COLUMN \"avatar_url\" TEXT;",
    "has_destructive_changes": false,
    "summary": "1 changes: 1 column added.",
    "diff_source": "live"
  },
  "error": null
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `job_id` | string | Job ID. |
| `status` | string | `"PENDING"`, `"PROCESSING"`, `"COMPLETED"`, `"TIMEOUT"`, or `"FAILED"` (uppercase). |
| `result` | object or null | When completed, a diff result: `source_label`, `target_label`, `changes` (schema-change objects), `sql` (the combined script, ready for "Save as migration"), `has_destructive_changes`, `summary` and `diff_source` (`live`). The same shape as `POST /schema/{connection_id}/diff` and as the diff-against-SQL and diff-against-backup jobs. |
| `error` | string or null | Error message when failed. |

### Backend behavior

- Reads job state from Redis.
- Returns 404 if the job has expired (1-hour TTL), does not exist, **or was created by a different workspace than the caller's**. A job from another workspace looks identical to an expired/nonexistent job — the response never reveals that a job exists for someone else, only that it either exists here or doesn't.
- Do not rely on `job_id` as a secret or capability token: it is not one — a leaked `job_id` grants nothing beyond what its owning workspace could already see, since a caller from a different workspace always gets 404 regardless of the `job_id`'s validity elsewhere.

### Frontend behavior

- Stop polling when `status` is `"COMPLETED"`, `"FAILED"`, or `"TIMEOUT"`.
- Render the diff result when completed.
- Show the error when failed.
- A 404 on a `job_id` you just received from `POST /diff` (as opposed to one that's simply old) most likely means the session's workspace context changed between the two calls — re-request the diff rather than retrying the same `job_id`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Job status returned. |
| `401` | No workspace context. |
| `404` | Job not found, expired, or belongs to a different workspace than the caller's. |

---

## GET /{connection_id}/tables/{table_name}/grants

List table-level GRANT entries for a table.

### Frontend intent

Call to render the Permissions section on the table detail page.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | The table. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema. |

### Response

Status: `200`

```json
{
  "grants": [
    {
      "grantee": "app_readonly",
      "privilege_type": "SELECT",
      "is_grantable": false
    }
  ],
  "total": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `grants` | array | One entry per (grantee, privilege) pair, from `information_schema.role_table_grants`. |
| `total` | integer | Grant count. |

### Backend behavior

- Reads directly from `information_schema.role_table_grants` filtered by schema/table — no caching.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Grants returned. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## POST /{connection_id}/grants

Grant a table-level privilege to a role.

### Frontend intent

Call when the user grants a privilege (SELECT, INSERT, etc.) to a role from the Permissions section.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Target table. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `grantee` | string | Yes | — | Role name. Must already exist on the connected database — validated against `pg_roles` before granting. |
| `privilege` | string | Yes | — | One of `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`, `ALL`. `MAINTAIN` needs PostgreSQL 17 or later; an older server answers `400 PRIVILEGE_NOT_SUPPORTED`, dry runs included. |
| `with_grant_option` | boolean | No | `false` | Whether the grantee can re-grant this privilege to others. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. Only `apply_mode`/`base_schema_epoch` take effect here — `confirmed`/`confirm_token`/`save_as_migration` are accepted but ignored. |

```json
{
  "table": "orders",
  "grantee": "app_readonly",
  "privilege": "SELECT",
  "with_grant_option": false,
  "dry_run": true
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse`. Risk:
- `security_sensitive` for `privilege: "ALL"` or `with_grant_option: true`.
- `normal` otherwise.

### Backend behavior

- Generates `GRANT ... ON ... TO ... [WITH GRANT OPTION]`.
- Validates `grantee` exists via `pg_roles` before executing (non-dry-run only) — returns `400` if the role does not exist.
- Broadcasts `grant_added` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Privilege granted or SQL previewed. |
| `400` | Invalid identifier, or grantee role does not exist. |
| `422` | `privilege` is not one of `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `ALL` (uppercase). |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## DELETE /{connection_id}/grants

Revoke a table-level privilege from a role.

### Frontend intent

Call when the user revokes a privilege from a role in the Permissions section.

### Authentication

Bearer token required.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `table` | string | Yes | — | Target table. |
| `schema_name` | string | No | `"public"` | PostgreSQL schema. |
| `grantee` | string | Yes | — | Role name. Must already exist on the connected database — validated against `pg_roles` before revoking, same as `POST /grants`. |
| `privilege` | string | Yes | — | One of `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `MAINTAIN`, `ALL`. `MAINTAIN` needs PostgreSQL 17 or later; an older server answers `400 PRIVILEGE_NOT_SUPPORTED`, dry runs included. |
| `dry_run` | boolean | No | `false` | Preview-only mode. |
| *SchemaChangeRequestFields* | — | — | — | See common fields. `confirmed`/`confirm_token` are honored; `save_as_migration` is accepted but ignored. |

```json
{
  "table": "orders",
  "grantee": "app_readonly",
  "privilege": "SELECT",
  "dry_run": false
}
```

### Response

Status: `200`

Returns `SqlPreviewResponse` with `risk_level: "normal"`.

### Backend behavior

- Validates `grantee` exists via `pg_roles` before executing (non-dry-run only) — returns `400` if the role does not exist.
- Generates `REVOKE ... ON ... FROM ...`.
- Revoking a privilege the grantee does not hold is a no-op in PostgreSQL — not an error, as long as the grantee role itself exists.
- Broadcasts `grant_revoked` WebSocket event on success.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Privilege revoked or SQL previewed. |
| `400` | Invalid identifier, or grantee role does not exist. |
| `422` | `privilege` is not one of `SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER`, `ALL` (uppercase). |
| `403` | Read-only connection. |
| `404` | Connection not found. |
| `409` | `MIGRATION_REGISTRATION_REQUIRED` or `DIRECT_APPLY_NOT_ALLOWED`: the change must go through the migration registry. `EXTENSION_OWNED_OBJECT`: the table belongs to an extension, so structural changes are refused. Stale schema and confirmation refusals are `200` with `status: blocked`, not `409`. |

---

## GET /{connection_id}/tables/{table_name}/referencing-foreign-keys

List foreign keys on other tables that reference this table (incoming/reverse foreign keys).

### Frontend intent

Call to render the "Reverse references" section on the table Relationships page — the outgoing-FK endpoints (`GET /{connection_id}/tables/{table_name}`) only show this table's own foreign keys, not tables pointing back at it.

### Authentication

Bearer token required.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |
| `table_name` | string | Yes | — | The referenced (target) table. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema of the referenced table. |

### Response

Status: `200`

```json
{
  "referencing_foreign_keys": [
    {
      "name": "fk_orders_user_id",
      "referencing_schema": "public",
      "referencing_table": "orders",
      "referencing_columns": ["user_id"],
      "referred_columns": ["id"],
      "on_delete": "CASCADE",
      "on_update": "NO ACTION"
    }
  ],
  "total": 1
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `referencing_foreign_keys` | array | One entry per incoming FK constraint. |
| `referencing_foreign_keys[].name` | string or null | Constraint name. |
| `referencing_foreign_keys[].referencing_schema` | string | Schema of the child table. |
| `referencing_foreign_keys[].referencing_table` | string | The child table that owns the FK (not the table in the path). |
| `referencing_foreign_keys[].referencing_columns` | array of strings | Columns on the referencing table. |
| `referencing_foreign_keys[].referred_columns` | array of strings | Columns on this table that are referenced. |
| `referencing_foreign_keys[].on_delete` | string | `ON DELETE` action. |
| `referencing_foreign_keys[].on_update` | string | `ON UPDATE` action. |
| `total` | integer | Referencing FK count. |

### Backend behavior

- Queries `pg_constraint` filtered on `contype = 'f'` and the *referenced* side (`confrelid`), the mirror image of the outgoing-FK introspection query.
- Returns an empty list (not 404) when no other table references this one. A nonexistent table also returns `200` with an empty list — the endpoint does not check table existence, so `404` covers only the connection case.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Referencing foreign keys returned (possibly empty). |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---



---

## GET /{connection_id}/access-matrix

Per-table RLS, policy, and grant summary with an exposure verdict.

### Frontend intent

Call to render the security access matrix tab or exposure dashboard in the schema editor.

### Authentication

Bearer token required. Any workspace member may view this metadata.

### Request

Path parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `connection_id` | UUID | Yes | Valid UUID | The connection. |

Query parameters:

| Field | Type | Required | Constraints | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | Defaults to `"public"` | PostgreSQL schema to inspect. |

### Response

Status: `200`

```json
{
  "tables": [
    {
      "table": "users",
      "kind": "table",
      "rls_enabled": true,
      "rls_forced": false,
      "rls_known": true,
      "policy_count": 2,
      "grants_known": true,
      "grants": [
        {"grantee": "authenticated", "privilege": "SELECT", "column": null}
      ],
      "exposure": {
        "level": "ok",
        "findings": [],
        "exposed_roles": []
      }
    }
  ],
  "summary": {
    "critical": 0,
    "warning": 0,
    "unknown": 0,
    "ok": 1
  }
}
```

### Backend behavior

- Introspects the target PostgreSQL schema for table definitions, RLS settings, security policies, and catalog grants.
- Evaluates exposure risks and computes verdicts (`critical`, `warning`, `unknown`, `ok`) for each table.
- Aggregates exposure counts into the summary envelope.

### Frontend behavior

- Render exposure summary chips and highlight tables with critical or warning security exposures.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Access matrix returned successfully. |
| `400` | User has no workspace or parameters invalid. |
| `401` | Authentication required. |
| `404` | Connection not found in workspace. |

## GET /{connection_id}/roles

The database roles a grant or a policy can name, to back a role picker.

### Authentication

Bearer token required. Any workspace member.

### Request

Path parameter `connection_id` (UUID). No query parameters and no body.

### Response

Status: `200`

```json
{
  "roles": [
    {
      "name": "anon",
      "can_login": false,
      "is_superuser": false,
      "bypasses_rls": false,
      "is_current": false,
      "is_data_api_role": true
    },
    {
      "name": "app_owner",
      "can_login": true,
      "is_superuser": false,
      "bypasses_rls": false,
      "is_current": true,
      "is_data_api_role": false
    }
  ],
  "total": 2
}
```

| Field | Type | Notes |
| --- | --- | --- |
| `roles[].name` | string | Role name, as `grantee` on grants and in `roles` on policies. |
| `roles[].can_login` | boolean | `LOGIN` role (a user) or not (a group). |
| `roles[].is_superuser` | boolean | Superusers bypass every privilege check. |
| `roles[].bypasses_rls` | boolean | `BYPASSRLS`: policies do not apply to it. |
| `roles[].is_current` | boolean | The connection's own role. Exactly one entry is `true`. |
| `roles[].is_data_api_role` | boolean | `anon` or `authenticated`. Granting to these exposes the table through the public data API, so such a grant is `security_sensitive`. |
| `total` | integer | Number of roles. |

### Backend behavior

- Reads `pg_roles` and leaves out PostgreSQL's built-in `pg_*` roles. Sorted by name.
- There is no `PUBLIC` entry: it is not a role. A policy with an empty `roles` list applies to `PUBLIC`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Roles returned. |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/types

The user-defined types of a schema: enums, domains and composite types. `GET /enums` stays for enums alone.

### Authentication

Bearer token required. Any workspace member.

### Request

| Query | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | Schema to list. |
| `kind` | string | No | all | `enum`, `domain` or `composite`. |

### Response

Status: `200`

```json
{
  "types": [
    {
      "name": "mood",
      "schema": "public",
      "kind": "enum",
      "comment": null,
      "owning_extension": null,
      "values": ["sad", "happy"],
      "base_type": null,
      "not_null": null,
      "default": null,
      "checks": null,
      "attributes": null
    },
    {
      "name": "positive_int",
      "schema": "public",
      "kind": "domain",
      "comment": null,
      "owning_extension": null,
      "values": null,
      "base_type": "integer",
      "not_null": true,
      "default": "1",
      "checks": [{ "name": "positive_int_check", "definition_sql": "CHECK ((VALUE > 0))" }],
      "attributes": null
    },
    {
      "name": "point2",
      "schema": "public",
      "kind": "composite",
      "comment": null,
      "owning_extension": null,
      "values": null,
      "base_type": null,
      "not_null": null,
      "default": null,
      "checks": null,
      "attributes": [
        { "name": "x", "data_type": "double precision" },
        { "name": "y", "data_type": "double precision" }
      ]
    }
  ],
  "total": 3
}
```

Fields that do not apply to a `kind` are `null`: `values` is for enums; `base_type`, `not_null`, `default` and `checks` for domains; `attributes` for composites. `owning_extension` names the extension a type belongs to (for example `citext`), or is `null`.

### Backend behavior

- Only standalone composite types (`CREATE TYPE ... AS (...)`) are listed. Every table also has a composite row type; those are the tables themselves and are not repeated here.
- Read-only. Creating domains and composite types is not offered yet; enums have their own write routes.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Types returned (possibly empty). |
| `404` | Connection not found. |
| `422` | `kind` is not one of the three. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## GET /{connection_id}/trigger-functions

Functions a trigger can execute (they return `trigger` and take no declared arguments), to back the function picker of `POST /tables/{table_name}/triggers`.

### Authentication

Bearer token required. Any workspace member.

### Request

| Query | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | all schemas | Only functions in this schema. `pg_catalog`, `information_schema` and toast schemas are never listed. |

### Response

Status: `200`

```json
{
  "functions": [
    { "name": "set_updated_at", "schema": "public", "language": "plpgsql", "comment": null, "owning_extension": null }
  ],
  "total": 1
}
```

### Backend behavior

- Reads `pg_proc` for functions returning `trigger` with no declared arguments. Sorted by schema, then name.
- `owning_extension` names the extension a function belongs to, or is `null`.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Functions returned (possibly empty). |
| `404` | Connection not found. |
| `400` | `CONNECTION_URL_REJECTED`: The stored connection URL was rejected as unsafe or malformed. |

---

## POST /{connection_id}/tables/{table_name}/triggers

Create a trigger that executes an existing trigger function.

### Frontend intent

Call from the table's Triggers tab when the person picks a function from `GET /trigger-functions`, the timing, the events and the level. Send `dry_run: true` first to show the SQL, then apply it like any other editor change.

### Authentication

Bearer token required. Same [Permission Guard](#permission-guard) as every editor write. Refused with `409 EXTENSION_OWNED_OBJECT` when the table belongs to an extension.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `name` | string | Yes | - | Trigger name, 1 to 63 characters. |
| `schema_name` | string | No | `"public"` | The table's schema. |
| `timing` | string | Yes | - | `BEFORE`, `AFTER` or `INSTEAD OF` (views only, and always `ROW`). |
| `events` | array of strings | Yes | - | One or more of `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, no repeats. `TRUNCATE` needs `level: STATEMENT`. |
| `level` | string | No | `"ROW"` | `ROW` or `STATEMENT`. |
| `update_columns` | array of strings | No | `[]` | `UPDATE OF` these columns. Only with an `UPDATE` event; empty means any update. |
| `function_schema` | string | No | `"public"` | Schema of the trigger function. |
| `function_name` | string | Yes | - | A function from `GET /trigger-functions`. |
| *SchemaChangeRequestFields* | | | | See common fields. |

A `WHEN` condition is not accepted: it would be raw SQL. A trigger with one can be created through a raw-SQL migration.

```json
{
  "name": "orders_set_updated_at",
  "timing": "BEFORE",
  "events": ["UPDATE"],
  "level": "ROW",
  "function_name": "set_updated_at",
  "dry_run": true
}
```

### Response

Status: `200`. `SqlPreviewResponse` with `risk_level: "normal"`. Broadcasts `schema_changed` with `change_kind: "trigger_created"` after a real apply.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Trigger created, registered or previewed. A missing function or a view-only rule PostgreSQL enforces comes back in `error` of the dry run. |
| `400` | The combination is invalid (no events, repeated events, `update_columns` without `UPDATE`, `INSTEAD OF` not `ROW`, `TRUNCATE` not `STATEMENT`). |
| `403` | Role, scope or connection access refused. |
| `409` | `EXTENSION_OWNED_OBJECT`. |
| `422` | Body validation failure. |
| `404` | Connection not found. |

---

## PATCH /{connection_id}/tables/{table_name}/triggers/{trigger_name}

Enable, disable or rename a trigger. Send `enable_state`, `new_name` or both.

### Frontend intent

Call from the trigger row's enable toggle or rename action. A toggle to `disabled` is `risky`, so show its `risk_reasons` before applying.

### Authentication

Bearer token required. Same [Permission Guard](#permission-guard) as every editor write. Refused with `409 EXTENSION_OWNED_OBJECT` when the table belongs to an extension.

### Request

Body: `application/json`

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | The table's schema. |
| `enable_state` | string or null | No | `null` | `origin` (enabled, fires normally), `disabled`, `replica` (fires only for replication), `always` (fires in every session mode). The same spelling as `triggers[].enable_state` on the table. |
| `new_name` | string or null | No | `null` | New trigger name. |
| *SchemaChangeRequestFields* | | | | See common fields. |

```json
{
  "enable_state": "disabled",
  "dry_run": true
}
```

### Response

Status: `200`. `SqlPreviewResponse`. `risk_level` is `risky` for `disabled` or `replica` (whatever the trigger enforces or records stops), `normal` for `origin` or `always`, `safe` for a rename alone. With both fields, the state changes first and the rename runs last. Broadcasts `trigger_altered` with the trigger's final name.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Trigger altered, registered or previewed. A trigger that does not exist comes back in `error` of the dry run. |
| `400` | An invalid identifier. |
| `403` | Role, scope or connection access refused. |
| `409` | `EXTENSION_OWNED_OBJECT`. |
| `422` | Neither `enable_state` nor `new_name` was sent, or an unknown `enable_state`. |
| `404` | Connection not found. |

---

## DELETE /{connection_id}/tables/{table_name}/triggers/{trigger_name}

Drop a trigger. `risk_level: "destructive"`, so it needs [confirmation](#migration-registration-and-confirmation).

### Frontend intent

Call from the trigger row's delete action. Expect the confirmation round trip: the first real call answers `CONFIRMATION_REQUIRED` with a token.

### Authentication

Bearer token required. Same [Permission Guard](#permission-guard) as every editor write. Refused with `409 EXTENSION_OWNED_OBJECT` when the table belongs to an extension.

### Request

Body: `application/json`, optional.

| Field | Type | Required | Default | Notes |
| --- | --- | --- | --- | --- |
| `schema_name` | string | No | `"public"` | The table's schema. |
| `cascade` | boolean | No | `false` | `CASCADE` instead of `RESTRICT`. |
| *SchemaChangeRequestFields* | | | | See common fields. |

```json
{
  "schema_name": "public",
  "dry_run": true
}
```

### Response

Status: `200`. `SqlPreviewResponse`. Broadcasts `trigger_dropped` after a real apply.

### Status Codes

| Code | When |
| --- | --- |
| `200` | Trigger dropped, registered, previewed, or held for confirmation. |
| `400` | An invalid identifier. |
| `403` | Role, scope or connection access refused. |
| `409` | `EXTENSION_OWNED_OBJECT`. |
| `404` | Connection not found. |

---

## Changelog

### 2026-12-13 NON-BREAKING

**Fixed**
- Documented that `INVALID_ROLLBACK_SQL` in a registry refusal is a `200` blocked result here, and the same code is a `400` refusal on the migrations-create and query-execute surfaces. No wire change — this corrects only the documentation.

**Frontend Migration**
- No client change required. Switch on the `INVALID_ROLLBACK_SQL` code, not the HTTP status, when handling rollback SQL that could never run.

---

### 2026-12-04

**Changed**
- Every error from the schema routes carries a code from one closed set (`SchemaErrorCode`), such as `TABLE_NOT_FOUND`, `SCHEMA_REQUEST_INVALID` or `NO_COLUMN_CHANGES`. The `error` text is unchanged. `detail` is now `{code, message}` where it used to be null, and `code` is the specific value where it used to be `HTTP_ERROR`. Connection lookups keep their `ConnectionErrorCode` values (`CONNECTION_NOT_FOUND` and the rest).

### 2026-11-30

**Breaking**
- `CreateSequenceBody.data_type` is the enum `smallint | integer | bigint`. The aliases `int2`, `int`, `int4` and `int8` (any case) are still accepted and stored as the full name; any other type, which PostgreSQL would have refused anyway, is now `422` up front.
- `CreateIndexBody` refuses `index.concurrently: true` with `concurrently: false` (`422`). The top-level flag used to overwrite the nested one silently, so the index was built blocking.
- `PUT /constraints/fk/{constraint_name}` and `PATCH /constraints/fk/{constraint_name}/rename` refuse a body name unlike the path (`constraint_name`, `old_name`) with `400 BODY_PATH_MISMATCH`, as column alter does. They used to ignore one of the two.
- Structural changes to a table that belongs to an extension are refused with `409 EXTENSION_OWNED_OBJECT`.
- `next_actions[].code` is a closed enum (`SchemaChangeNextActionCode`) instead of a free pattern. The values are the ones the server already sent.

**Added**
- `GET /{connection_id}/roles`, `GET /{connection_id}/types` (enums, domains and composite types), `GET /{connection_id}/trigger-functions`.
- Trigger writes: `POST /{connection_id}/tables/{table_name}/triggers`, `PATCH` and `DELETE /{connection_id}/tables/{table_name}/triggers/{trigger_name}`, with `schema_changed` kinds `trigger_created`, `trigger_altered` and `trigger_dropped`.
- `MAINTAIN` in the grant and revoke `privilege` enum, refused below PostgreSQL 17 with `400 PRIVILEGE_NOT_SUPPORTED`.
- `schema_name` on `schema_changed` frames from the editor.

**Fixed**
- `POST /schema/diff` and the diff-against-SQL and diff-against-backup jobs document which side `result.sql` changes. The SQL and backup jobs produced SQL that changed the provided schema to match the live database, the reverse of their labels; `result.sql` now changes the live database, so "Save as migration" registers what the person saw.
- Constraint list and detail examples use the real field names (`type: primary_key`, `referred_table`, `definition_sql`, `deferrable`, `deferred`). `projection_confidence` is `complete | partial | unsupported`.
- Documented which governance policy applies to a schema-editor change (the connection's or the workspace's, never an environment's), that an explicit `apply_mode` is never replaced, and that `CONFIRMATION_UNAVAILABLE` has no `Retry-After`.

### 2026-11-29

**Breaking**
- `DELETE /{connection_id}/tables/{table_name}` and `DELETE /{connection_id}/indexes/{index_name}` take `schema_name`, `cascade`, `dry_run`, `apply_mode`, `base_schema_epoch`, `confirmed` and `confirm_token` in an optional JSON body, not the query string. A client still sending them in the query string gets `400` `OPTIONS_MOVED_TO_BODY` and nothing is attempted. The token no longer appears in URLs, proxy logs or the access log.
- Everywhere a sequence is returned (`GET /{connection_id}/sequences`, `/sequences/{sequence_name}`, the full schema `GET /{connection_id}`, and the live and projected schemas embedded in other responses) `start`, `increment`, `min_value` and `max_value` are strings of digits. Values past 2^53 (a `bigint` sequence's default maximum is 9223372036854775807) were rounded by the browser as numbers. `POST` and `PATCH /sequences` accept an integer or a digit string for their numeric fields and refuse anything outside `bigint` with `422`.
- `POST /schema/diff` jobs complete with a diff result object (`changes`, `sql`, `summary`, `diff_source: "live"`), not a bare list of changes, so the console can compare two connections and save the result as a migration.
- `SqlPreviewResponse` no longer has a `confirm_token` field. It was always `null`; the token is in the `CONFIRMATION_CHALLENGE` warning. The token lasts 10 minutes, not 15.

**Added**
- `is_partitioned` and `partition_of` on the table list and table detail. `kind` is unchanged.
- `CONFIRMATION_UNAVAILABLE`, returned when no token can be issued. A `CONFIRMATION_INVALID` refusal now carries a fresh `CONFIRMATION_CHALLENGE` warning.
- `SchemaRefusalResponse`: the `400` and `409` bodies of every schema write route are declared, with the codes `MIGRATION_REGISTRATION_REQUIRED`, `DIRECT_APPLY_NOT_ALLOWED`, `GRANTEE_ROLE_NOT_FOUND` (new, was an untyped `400`) and `BODY_PATH_MISMATCH` (new, was an untyped `400`).

**Fixed**
- `POST /{connection_id}/tables` no longer limits the number of tables. The limit read a key no plan defined (so every plan got 20), and it only guarded the visual route while the SQL editor, migrations and imports created tables freely.
- Confirmation tokens are consumed atomically: two simultaneous submits can no longer both pass.
- `GET /{connection_id}/tables`, `GET /{connection_id}/tables/{table_name}` and `GET /{connection_id}` reported every view and materialized view as `kind: "table"`, and never loaded `view_definition`: the database driver returns `relkind` as bytes, which matched no kind. They now report `view` and `materialized_view`.
- `SqlPreviewResponse.code` is a closed enum instead of a free string, so generated clients get every code the registry and migration governance can return.
- The docs listed `409 STALE_SCHEMA` and `400` for a bad token. Those are `200` with `status: "blocked"`, and always were.

### 2026-11-28 NON-BREAKING

**Added**
- `GET /{connection_id}` (`SchemaSnapshot`) and `GET /{connection_id}/tables/{table_name}` (`TableDetailResponse`): `TableInfo` now includes `triggers` (user-defined triggers ordered deterministically by table and trigger name with `name`, `timing`, `events`, `level`, `when_expression`, `update_columns`, `function_binding`, `enable_state`).
- `UnreadableEntity.type` on `SchemaSnapshot` now allows `"trigger"` in addition to `"schema"` when trigger catalog introspection fails. Its `reason` starts with `permission_error:` when the role lacks access and `introspection_error:` otherwise.
- `TableInfo.triggers_known` (boolean): `false` when the trigger catalog could not be read, so an empty `triggers` list is never read as "no triggers".

### 2026-11-23

**Fixed**
- The RLS endpoints now deliver their `schema_changed` events. `rls_enabled`, `rls_disabled`, `rls_forced` and `rls_no_force` were rejected by the frame contract, so no frame reached the client.

### 2026-11-22

**Changed**
- The table-limit `403` carries `ENTITLEMENT_EXCEEDED`. See [Coded 403s](./teams.md#coded-403s).
- Role refusals return `code: "INSUFFICIENT_ROLE"` with `required_role` and `current_role` in `detail` instead of a bare message. See [Role refusals](./teams.md#role-refusals).

### 2026-11-19

**Documentation**
- `apply_mode` lists all five values (`queued` was missing) and a new Apply modes table says what each one does.

**Changed**
- `GET /{connection_id}/tables/{table_name}`: the response is now declared as `TableDetailResponse` in OpenAPI (column metadata, epoch objects and `projected_stale_schema_decision` are typed). The wire shape is unchanged.
- `GET /{connection_id}` (`SchemaSnapshot`), `GET /{connection_id}/tables` (`TableListResponse`), `GET /{connection_id}/projected` (`ProjectedSchemaResponse`) and `GET /{connection_id}/tables/{table_name}/projected` (`ProjectedTableResponse`) are declared the same way, so every table and column the API returns, including `live_state`, carries the typed column fields. The wire shape is unchanged. The projection engine's own structures (`projected_schema`, `pending_projected_state`, `source_mappings`, `warnings` and the like) stay free-form objects.
- Every other read in this router is declared too: `column-types`, `index-methods`, `policy-capabilities`, `/schemas`, `/schema-epochs`, `/pending-changes` (each item is `PendingSchemaChange`, also used for `pending_schema_changes`), `/constraints`, `/sequences`, `/enums`, `/tables/{table}/policies`, `/grants`, `/access-matrix` and `/referencing-foreign-keys`. The wire shapes are unchanged, including the keys that differ between routes (`schema_name` on sequences, `schema` on enums, `privilege_type` on grants). `projection_banner` and the migration conflict report stay free-form objects.

### 2026-10-06 (2) — BREAKING

**Added**
- `GET /{connection_id}/schemas`: new section. Was live (single `pg_namespace` query returning `{"schemas": [...]}`) but undocumented.

**Fixed**
- `GET /column-types`, `GET /index-methods`, `GET /policy-capabilities`: documented as Bearer-required; all three handlers take no auth params and are unauthenticated.
- `GET /policy-capabilities`: `operand_kinds` was `["column", "auth_uid", "jwt_claim", "literal", "current_setting"]`; wire values are `["column", "literal", "auth_uid", "auth_jwt_claim", "current_user", "current_role"]`. `limits.max_expression_depth` was `5`; the backend enforces `12`.
- `GET /index-methods`: response entries use `method` (not `name`), include `description`, use `vector_*` `with_options` spellings, and cover all 10 methods including `rum`/`bloom`.
- `GET /{connection_id}`: `extensions` is an array of objects (`name`, `default_version`, `installed_version`, `comment`), not strings; top-level `database`, `schemas`, `unreadable_entities` were undocumented.
- `GET /{connection_id}/tables`: items are `{name, schema, kind, row_count_estimate, comment}` with `kind` mapped to `"table"`/`"view"`/`"materialized_view"` — not `{name, kind: "r", row_estimate}`.
- `GET /{connection_id}/tables/{table_name}` and `GET /{connection_id}/tables/{table_name}/policies`: policies carry flat `source`/`editable_visual`/`policy_ast`/`metadata_sql_hash`/`metadata_updated_at` — there is no nested `visual_metadata` object and no `round_trippable` key. `schema_epochs` is `{schema_name, table_name, schema_epoch, object_schema_epochs[]}` (no `table_epoch`); `object_schema_epochs` is an array of `{schema_name, table_name, object_type, object_name, epoch}` rows.
- `GET /{connection_id}/schema-epochs`: same epoch-shape fix as above.
- `GET /{connection_id}/sequences`: items use `start` (not `start_value`) and never include `last_value`.
- `POST /diff`, `GET /diff/{job_id}/status`: `status` values are uppercase `PENDING`/`PROCESSING`/`COMPLETED`/`TIMEOUT`/`FAILED` (not lowercase `pending`/`running`/`completed`/`failed`); `result` is a diff result object (`changes`, `sql`, `summary`, ...), not a `tables_added` object.
- `DELETE /{connection_id}/enums/{enum_name}/values/{value}`: returns HTTP `200` with body `status: "blocked"`, not HTTP `409`.
- `POST /{connection_id}/sequences`: increment-zero surfaces as `422`, not `400`.
- `DELETE /{connection_id}/tables/{table_name}`, `DELETE /{connection_id}/columns`: non-`dry_run` requests are intercepted by the migration registry (registry `confirmed`/token semantics, `STALE_SCHEMA` outcomes) — the documented Redis TTL-token flow described unreachable code.
- `PUT /{connection_id}/constraints/fk/{constraint_name}`: the body `constraint_name` is authoritative; the path segment is not compared. `PATCH .../rename`: the path segment is authoritative; body `old_name` is ignored.
- `save_as_migration` is honored only on `POST /tables`, the four RLS toggles, and the three policy routes — accepted but silently ignored everywhere else (including `POST /grants`, where `confirmed`/`confirm_token` are also ignored).

**Frontend Migration**
- Drop auth headers on the three static catalog calls (harmless if kept, but no longer required).
- Read policy visual-editability from `editable_visual`, not `visual_metadata.round_trippable`; stop reading `table_epoch`, `row_estimate`, `start_value`, `last_value`, lowercase diff statuses, and `result.tables_added` — none exist on the wire.
- Send contractual `vector_*` keys (flat on `index`) for vector index options; send identical names in FK alter/rename path and body.
- Poll diff `status` against uppercase values and handle `TIMEOUT`; render `result` as a diff result object (`result.changes` is the list).
- Expect registry-shaped responses (`status`/`code`/`migration_id`) on `dry_run=false` deletes.

### 2026-10-06 — NON-BREAKING

**Added**
- `GET /column-types`: 11 column-usable built-in types from the production type inventory — `timetz`, `bit`, `varbit`, `jsonpath`, `xml`, `int4multirange`, `int8multirange`, `nummultirange`, `tsmultirange`, `tstzmultirange`, `datemultirange`. Catalog grows 49 → 60. All return `requires_extension: null`; `timetz` returns the `current_time` smart default (same as `time`), the rest return `smart_defaults: []`.

**Frontend Migration**
- Append the 11 `name` values above to `COLUMN_TYPES` in `column-types.ts` to match the backend snapshot; no extension badges for the new types.
- Offer the `current_time` quick-pick for `timetz` as already done for `time`.

### 2026-07-05 (2)

**Fixed**

- `GET /{connection_id}/tables/{table_name}` — `foreign_keys[]` entries were serialized with `referred_table`/`referred_columns`/`referred_schema` instead of the documented `ref_table`/`ref_columns`/`ref_schema` (see [Field] section above). The backend's `ForeignKeyInfo` model had no serialization alias for these fields, so every outgoing FK in a table's schema response was missing the keys the frontend and this doc expect entirely.

**Impact**

- The Relationships tab's outgoing-FK list (and the edit-FK form, which reads the same fields) rendered `public.()` — an empty referenced table/columns — for every table with at least one foreign key, since `fk.ref_table`/`fk.ref_columns` were `undefined` on the wire.
- Fixed by aliasing `ForeignKeyInfo.referred_table` → `ref_table`, `referred_columns` → `ref_columns`, `referred_schema` → `ref_schema` in `domains/schema/introspection.py`, with `populate_by_name=True` so existing keyword-arg construction elsewhere in the backend keeps working unchanged.
- No other endpoint was affected: `referencing-foreign-keys` uses a separate model (`ReferencingForeignKeyInfo`) that was already field-named correctly.

### 2026-07-05

**Added**

- `POST /{connection_id}/constraints/pk` — create primary key constraints (including composite/multi-column PKs). Dropping a PK reuses the existing generic `DELETE /{connection_id}/constraints/{constraint_name}`.
- `GET /{connection_id}/tables/{table_name}/grants` — list table-level GRANT entries.
- `POST /{connection_id}/grants` / `DELETE /{connection_id}/grants` — grant/revoke table-level privileges (SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, ALL) to/from a role.
- `GET /{connection_id}/tables/{table_name}/referencing-foreign-keys` — list incoming foreign keys from other tables that reference this table.

**Fixed**

- `GET /{connection_id}`, `GET /{connection_id}/tables/{table_name}`, and `GET /{connection_id}/tables/{table_name}/policies` — corrected the documented `rls` response field from `boolean` to the actual object shape `{"enabled": boolean, "forced": boolean}`. The backend has returned this object (not a bare boolean) all along; only the documentation was wrong. `forced` reflects `pg_class.relforcerowsecurity` and was previously undocumented, giving the false impression that force-RLS status wasn't exposed anywhere.

**Impact**

- The Columns/Constraints "Mark as primary key" action and the Permissions section no longer need to ship as disabled/read-only stubs — both now have real write endpoints.
- The Relationships page can now populate its "Reverse references" card instead of showing a static placeholder.
- Frontend code that read `rls` as a plain boolean (matching the old doc) has been reading the wrong shape — it should read `rls.enabled` and `rls.forced` instead. This is very likely the actual cause of "FORCE unknown" showing in the Policies UI: the frontend was typed against this doc, not against the real backend response.
