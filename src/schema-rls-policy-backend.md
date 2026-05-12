# Schema editor RLS/policy backend contract

This document captures the backend contract for the no-SQL schema editor RLS/policy work. It maps to implementation-plan items 12-15: rollout slices, endpoint inventory, request examples, and definition of done.

## 12. Backend rollout slices

The backend is split into independently reviewable surfaces:

1. **Validated SQL primitives**
   - Structured policy/RLS models live in `domains/schema/builder.py`.
   - SQL is derived from validated backend objects, not trusted from client-authored predicates.

2. **Authoritative introspection**
   - PostgreSQL catalog state remains authoritative for RLS and policies.
   - `domains/schema/introspection.py` reads `pg_class` and `pg_policies` for actual database state.

3. **Visual metadata derivative**
   - `schema_policy_metadata` stores only app-created visual ASTs for round-tripping.
   - Metadata never proves that a policy exists; it is attached only to policies that are currently introspected from PostgreSQL.

4. **Mutation endpoints**
   - `domains/schema/router/editor.py` exposes first-class endpoints for table bundles, RLS, and policy CRUD.
   - Security-decreasing operations still require confirmation unless they are saved as migrations.

5. **Migration-save mode**
   - Visual operations can save generated SQL as an `auto` migration instead of executing DDL.
   - Migration records are the source of truth for pending visual-operation work.

## 13. Endpoint inventory

All endpoints are under `/schema` and require the normal authenticated workspace context.

### Existing table RLS

| Method | Path | Purpose | Confirmation |
|---|---|---|---|
| `POST` | `/{connection_id}/tables/{table_name}/rls/enable` | Enable row-level security. | No |
| `POST` | `/{connection_id}/tables/{table_name}/rls/disable` | Disable row-level security. | Yes when executing immediately |
| `POST` | `/{connection_id}/tables/{table_name}/rls/force` | Force RLS for table owner. | No |
| `POST` | `/{connection_id}/tables/{table_name}/rls/no-force` | Remove forced RLS. | Yes when executing immediately |

### Existing table policies

| Method | Path | Purpose | Confirmation |
|---|---|---|---|
| `GET` | `/{connection_id}/tables/{table_name}/policies` | Return authoritative RLS state, policies, and visual metadata when available. | N/A |
| `POST` | `/{connection_id}/tables/{table_name}/policies` | Create a policy from a validated AST. | No |
| `PATCH` | `/{connection_id}/tables/{table_name}/policies/{policy_name}` | Rename/update roles/update `USING`/update `WITH CHECK`. | No |
| `DELETE` | `/{connection_id}/tables/{table_name}/policies/{policy_name}` | Drop a policy. | Yes when executing immediately |

### New-table bundle

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/{connection_id}/tables` | Create a table and optionally bundle constraints, indexes, RLS, policies, or save the generated SQL as a migration. |

## 14. Example request shapes

### Create table with indexes, constraints, RLS, and policy

```json
{
  "schema_name": "public",
  "table_name": "orders",
  "columns": [
    {"name": "id", "data_type": "UUID", "primary_key": true, "default": "gen_random_uuid()"},
    {"name": "owner_id", "data_type": "UUID", "nullable": false},
    {"name": "customer_id", "data_type": "UUID", "nullable": false},
    {"name": "reference", "data_type": "TEXT", "nullable": false},
    {"name": "amount", "data_type": "NUMERIC", "nullable": false}
  ],
  "foreign_keys": [
    {
      "name": "fk_orders_customer",
      "columns": ["customer_id"],
      "ref_table": "customers",
      "ref_columns": ["id"],
      "on_delete": "CASCADE"
    }
  ],
  "check_constraints": [
    {
      "name": "ck_orders_amount_positive",
      "column_name": "amount",
      "constraint": {"operator": ">", "value": 0}
    }
  ],
  "unique_constraints": [
    {"name": "uq_orders_reference", "columns": ["reference"]}
  ],
  "indexes": [
    {"name": "ix_orders_owner_id", "columns": ["owner_id"], "method": "btree"}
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
  "dry_run": false
}
```

### Save a visual operation as a migration

```json
{
  "schema_name": "public",
  "table_name": "orders",
  "columns": [
    {"name": "id", "data_type": "UUID", "primary_key": true}
  ],
  "save_as_migration": true,
  "migration_label": "create orders table"
}
```

### Create a policy on an existing table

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

### Disable RLS through confirmation

Phase 1:

```json
{
  "schema_name": "public",
  "confirmed": false,
  "dry_run": false
}
```

Phase 2:

```json
{
  "schema_name": "public",
  "confirmed": true,
  "confirm_token": "token-from-phase-1",
  "dry_run": false
}
```

## 15. Definition of done

The backend RLS/policy feature is considered complete when all of the following are true:

- [x] Policy/RLS operations are represented by structured backend models rather than raw client SQL.
- [x] Every identifier that enters generated SQL is validated by backend code.
- [x] Generated SQL can be previewed with `dry_run`.
- [x] Generated SQL can be saved as a migration without executing DDL.
- [x] Security-decreasing immediate operations use confirmation tokens.
- [x] PostgreSQL remains authoritative for policy/RLS existence and enforcement.
- [x] Visual metadata is treated as derivative and attached only to introspected policies.
- [x] New-table creation supports bundled columns, constraints, indexes, RLS, and policies.
- [x] Backend responses include migration metadata for save-as-migration flows.
- [x] Backend validators reject unsafe payloads for bundled schema operations.

## 16. Recommended first frontend integration slice

The first frontend slice should start with the machine-readable capability endpoint rather than hard-coding backend assumptions:

```http
GET /schema/policy-capabilities
```

The endpoint returns:

- supported policy commands and modes;
- supported expression operators and operand kinds;
- policy-expression safety limits;
- enabled backend feature flags;
- security-decreasing operations that require confirmation;
- canonical route templates for RLS and policy operations.

This is intentionally static and O(1). It lets the frontend render only controls the backend actually supports, while keeping PostgreSQL and the backend validators as the authority for execution.
