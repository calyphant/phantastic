# Frontend guide: no-SQL RLS, policies, and schema operations

## 1. Product goal

The goal is **All ability with visual UI and optional SQL authoring for the user**.

Users should be able to create and manage tables, columns, indexes, constraints, RLS, and policies through visual UI controls. SQL remains available as a **generated preview** and as a **power-user transparency/debugging feature**, but it must not be the primary input method.

### What this means for frontend UX

- Users choose operations through forms, builders, toggles, menus, and templates.
- The frontend sends structured JSON payloads to the backend.
- The backend validates everything and generates SQL.
- The UI may display generated SQL in a preview/review panel, but users should not need to type SQL.
- For dangerous/security-decreasing operations, the UI must show a confirmation step using the backend confirmation token.
- For teams using migration workflows, the UI should offer **Apply now** and **Save as migration** options.

### Source-of-truth rule

- PostgreSQL is authoritative for actual schema/RLS/policy state.
- `schema_policy_metadata` is derivative metadata for visual round-tripping only.
- The UI must never treat visual metadata alone as proof that a policy exists.

---

## 2. Global API format

### Base prefix

All schema-editor endpoints below are under:

```http
/schema
```

### Required headers

Use the same application auth headers as the rest of the API:

```http
Authorization: Bearer <access_token>
Content-Type: application/json
Accept: application/json
```

### Common response shape for mutation/preview endpoints

Most create/alter/drop endpoints return:

```json
{
  "sql": ["...generated SQL..."],
  "dry_run": true,
  "error": null,
  "requires_confirmation": false,
  "confirm_token": null,
  "message": "Dry run successful.",
  "extensions_required": [],
  "migration_id": null,
  "migration_version": null,
  "migration_label": null
}
```

Field meanings:

| Field | Meaning | UI treatment |
|---|---|---|
| `sql` | Backend-generated SQL statements. | Show in optional SQL preview/review panel. Do not make user edit it. |
| `dry_run` | Whether the operation was preview-only. | If `true`, show preview/safe validation state. |
| `error` | Backend execution/validation error, if any. | Show error banner/toast and block success state. |
| `requires_confirmation` | Whether user must resubmit with confirmation token. | Show destructive/security confirmation UI. |
| `confirm_token` | One-time token for confirmed execution. | Store only in current UI flow; do not persist long-term. |
| `message` | Human-readable backend status. | Show as info/success/warning message depending on context. |
| `extensions_required` | Extensions needed by generated operation. | Show preflight warning or requirement list. |
| `migration_id` | Created migration id when `save_as_migration=true`. | Link to migration detail/timeline. |
| `migration_version` | Created migration version. | Show in migration success message. |
| `migration_label` | Created migration label. | Show in migration success message. |

---

## 3. UI state semantics

### Success

Use success state when:

- `error` is `null`;
- `requires_confirmation` is `false`;
- and either:
  - `dry_run=false` for an executed operation; or
  - `migration_id` is present for a saved migration.

Examples:

- “Table created.”
- “Policy created.”
- “Migration saved: create orders table.”

### Info

Use info state when:

- `dry_run=true` and `error=null`;
- generated SQL is available for review;
- capabilities are loaded;
- introspected external policy is shown as database-managed.

Examples:

- “Preview only. No changes were applied.”
- “This policy was created outside the visual editor. It can be viewed but may not be visually editable.”

### Warning

Use warning state when:

- `extensions_required` is non-empty;
- `requires_confirmation=true`;
- operation is security-decreasing;
- policy exists in PostgreSQL but has no visual metadata;
- operation is saved as a migration and therefore not yet applied.

Examples:

- “This action disables RLS. Confirm before applying.”
- “Saved as migration. The database schema has not changed yet.”
- “This policy is database-managed and may not round-trip in the visual editor.”

### Error

Use error state when:

- HTTP status is `400`, `401`, `403`, `404`, `409`, `422`, or `503`;
- response body has `error` set;
- backend returns validation failure from Pydantic or DDL execution failure.

Common meanings:

| Status | Meaning | Frontend action |
|---|---|---|
| `400` | Invalid request or invalid operation shape. | Highlight invalid form fields or show backend detail. |
| `401` | No valid authenticated workspace/session. | Redirect/login or workspace picker. |
| `403` | Connection role lacks write privileges. | Show permission/role error. |
| `404` | Connection/table/policy target not found. | Refresh schema and show not found. |
| `422` | Request schema validation failed. | Highlight malformed payload. |
| `503` | Required backend dependency unavailable, often Redis or DB connection. | Show retry/degraded-state message. |

---

## 4. Capability discovery: first frontend call

Before rendering the visual RLS/policy builder, call:

```http
GET /schema/policy-capabilities
```

### Expected response

```json
{
  "policy_commands": ["ALL", "SELECT", "INSERT", "UPDATE", "DELETE"],
  "policy_modes": ["PERMISSIVE", "RESTRICTIVE"],
  "expression_operators": ["AND", "OR", "NOT", "=", "!=", ">", ">=", "<", "<=", "IS NULL", "IS NOT NULL", "IN"],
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

### Frontend expectation

Use this endpoint to drive:

- which policy commands to show;
- which operators to show in the expression builder;
- max nesting depth for condition groups;
- whether to show save-as-migration;
- which operations require confirmation.

---

## 5. Schema introspection and policy listing

### Table detail

```http
GET /schema/{connection_id}/tables/{table_name}?schema_name=public
```

Returns table metadata including columns, constraints, indexes, RLS state, and policies.

### Policy-focused read

```http
GET /schema/{connection_id}/tables/{table_name}/policies?schema_name=public
```

Expected response:

```json
{
  "rls": {
    "enabled": true,
    "forced": false
  },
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
        "name": "orders_select_own",
        "command": "SELECT",
        "roles": ["authenticated"],
        "using": {
          "operator": "=",
          "left": {"kind": "column", "column": "owner_id"},
          "right": {"kind": "auth_uid"}
        }
      },
      "metadata_sql_hash": "...",
      "metadata_updated_at": "2026-05-12T00:00:00+00:00"
    }
  ],
  "total": 1
}
```

### Policy source display rules

| `source` | `editable_visual` | UI behavior |
|---|---:|---|
| `visual_editor` | `true` | Open in full visual editor using `policy_ast`. |
| `database` | `false` | Show read-only SQL-like expression display or offer limited actions: rename/drop/recreate. |

---

## 6. Policy expression AST

The UI must build policy conditions as JSON AST nodes.

### Operand kinds

| Kind | Required fields | Example |
|---|---|---|
| `column` | `column` | `{ "kind": "column", "column": "owner_id" }` |
| `literal` | `value` | `{ "kind": "literal", "value": "active" }` |
| `auth_uid` | none | `{ "kind": "auth_uid" }` |
| `auth_jwt_claim` | `claim` | `{ "kind": "auth_jwt_claim", "claim": "workspace_id" }` |
| `current_user` | none | `{ "kind": "current_user" }` |
| `current_role` | none | `{ "kind": "current_role" }` |

### Basic expression

```json
{
  "operator": "=",
  "left": {"kind": "column", "column": "owner_id"},
  "right": {"kind": "auth_uid"}
}
```

### Grouped expression

```json
{
  "operator": "AND",
  "left": {
    "operator": "=",
    "left": {"kind": "column", "column": "workspace_id"},
    "right": {"kind": "auth_jwt_claim", "claim": "workspace_id"}
  },
  "right": {
    "operator": "IN",
    "left": {"kind": "column", "column": "status"},
    "right": [
      {"kind": "literal", "value": "draft"},
      {"kind": "literal", "value": "published"}
    ]
  }
}
```

### Validation UX

Prevent users from exceeding backend limits when possible:

- max expression depth: from `/schema/policy-capabilities`;
- JWT claim length: from `/schema/policy-capabilities`;
- literal string length: from `/schema/policy-capabilities`;
- `IN` list must contain literals only;
- `SELECT` and `DELETE` policies use `USING` only;
- `INSERT` policies use `WITH CHECK` only;
- `UPDATE` and `ALL` may use either or both.

The backend still validates everything, even if frontend validation is present.

---

## 7. Create table bundle

### Endpoint

```http
POST /schema/{connection_id}/tables
```

### Modes

| Mode | Request flags | Result |
|---|---|---|
| Preview | `dry_run=true` | Backend validates/generates SQL; no persistence. |
| Apply now | `dry_run=false`, `save_as_migration=false` | Backend executes DDL and broadcasts schema change. |
| Save as migration | `save_as_migration=true`, `dry_run=false` | Backend stores generated SQL as migration; no DDL execution. |

`dry_run=true` and `save_as_migration=true` are mutually exclusive.

### Request example

```json
{
  "schema_name": "public",
  "table_name": "orders",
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
    "forced": false,
    "policies": [
      {
        "name": "orders_select_own",
        "command": "SELECT",
        "mode": "PERMISSIVE",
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

### Important frontend restrictions

- Do not allow concurrent indexes inside create-table bundles.
- If RLS policies are included, `rls.enabled` must be `true`.
- Show SQL preview as generated output, not editable input.

---

## 8. RLS operations

### Enable RLS

```http
POST /schema/{connection_id}/tables/{table_name}/rls/enable
```

Body:

```json
{
  "schema_name": "public",
  "dry_run": false
}
```

### Disable RLS

```http
POST /schema/{connection_id}/tables/{table_name}/rls/disable
```

This is security-decreasing and requires confirmation when applying immediately.

Phase 1 body:

```json
{
  "schema_name": "public",
  "confirmed": false,
  "dry_run": false
}
```

Phase 1 response has:

```json
{
  "requires_confirmation": true,
  "confirm_token": "...",
  "dry_run": true,
  "message": "This is a destructive operation..."
}
```

Phase 2 body:

```json
{
  "schema_name": "public",
  "confirmed": true,
  "confirm_token": "token-from-phase-1",
  "dry_run": false
}
```

### Force and no-force

```http
POST /schema/{connection_id}/tables/{table_name}/rls/force
POST /schema/{connection_id}/tables/{table_name}/rls/no-force
```

- `force` does not require confirmation.
- `no-force` requires confirmation when applying immediately.

---

## 9. Policy CRUD

### Create policy

```http
POST /schema/{connection_id}/tables/{table_name}/policies
```

Body:

```json
{
  "schema_name": "public",
  "policy": {
    "name": "orders_insert_own",
    "command": "INSERT",
    "mode": "PERMISSIVE",
    "roles": ["authenticated"],
    "with_check": {
      "operator": "=",
      "left": {"kind": "column", "column": "owner_id"},
      "right": {"kind": "auth_uid"}
    }
  },
  "dry_run": false
}
```

### Alter policy

```http
PATCH /schema/{connection_id}/tables/{table_name}/policies/{policy_name}
```

Can rename, update roles, update `USING`, and/or update `WITH CHECK`.

Body:

```json
{
  "schema_name": "public",
  "new_name": "orders_select_own_v2",
  "roles": ["authenticated"],
  "using": {
    "operator": "=",
    "left": {"kind": "column", "column": "owner_id"},
    "right": {"kind": "auth_uid"}
  },
  "dry_run": false
}
```

### Drop policy

```http
DELETE /schema/{connection_id}/tables/{table_name}/policies/{policy_name}
```

This requires confirmation when applying immediately.

Body:

```json
{
  "schema_name": "public",
  "confirmed": false,
  "dry_run": false
}
```

---

## 10. Save as migration

Any supported visual operation with `save_as_migration` will return migration metadata and will not execute DDL.

Example:

```json
{
  "schema_name": "public",
  "save_as_migration": true,
  "migration_label": "enable RLS for orders"
}
```

Expected success response:

```json
{
  "sql": ["ALTER TABLE ..."],
  "dry_run": false,
  "error": null,
  "message": "Migration saved. No schema changes were executed.",
  "migration_id": "...",
  "migration_version": "...",
  "migration_label": "enable RLS for orders"
}
```

Frontend should show:

- success/info: “Migration saved.”
- warning/info: “Database schema has not changed yet.”
- link/button to migration timeline.

---

## 11. WebSocket/schema refresh expectation

Mutation endpoints broadcast `schema_changed` after successful immediate execution. The frontend should:

1. Optimistically show operation success only after HTTP success.
2. Listen for `schema_changed` events.
3. Debounce schema refresh.
4. Refetch table detail or policy list after relevant changes.

When saving as a migration, do not expect immediate schema change. Instead, update migration UI/timeline.

---

## 12. Recommended UI layout

### Table page tabs

- Data
- Columns
- Relationships
- Constraints
- Indexes
- Policies
- Settings

### Policies tab

Sections:

1. RLS status card
   - Enabled/disabled
   - Forced/not forced
   - Enable/disable/force/no-force actions
2. Policies list
   - Policy name
   - Command
   - Roles
   - Source: visual editor/database
   - Editable status
3. Policy builder drawer/modal
   - Name
   - Command
   - Mode
   - Roles
   - USING condition builder
   - WITH CHECK condition builder
   - Preview generated SQL
   - Apply now / Save as migration

---

## 13. Non-goals for frontend

Do not build the first version around raw SQL input.

Allowed:

- generated SQL preview;
- copy SQL button;
- advanced “raw SQL migration” elsewhere in the product.

Not allowed as primary RLS/policy workflow:

- raw `USING (...)` text box;
- raw `WITH CHECK (...)` text box;
- requiring users to paste generated SQL into migrations manually.