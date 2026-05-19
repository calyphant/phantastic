# Visual Migration Integration and Conflict Management Plan

## Purpose

Calyph's long-term direction is a visual-first, SQL-optional database platform that closes the skill gap between non-specialist users and safe database development. Users should be able to create tables, add columns, install extensions, adjust constraints, manage indexes, configure RLS policies, import data, and evolve schemas visually, while the backend remains the only trusted authority for validation, SQL generation, migration registration, ordering, and execution.

This document consolidates the migration integration and conflict-management plan discussed for the platform. It intentionally includes both near-term implementation guidance and future ideas so context is not lost, even when some items are deferred.

For the concrete build sequence, route-conversion plan, database changes, API changes, rollout steps, and definition of done, see [`visual-migration-implementation-plan.md`](./visual-migration-implementation-plan.md).

## Core Thesis

The migration domain should remain a dedicated domain. The goal is not to remove migrations or hide them from the backend. Instead, every schema-structure-changing action anywhere in the product should automatically register into the migration tree.

In other words:

```text
Visual schema/table/policy/extension action
  -> backend validates structured intent
  -> backend compiles safe SQL
  -> backend registers migration in migration tree
  -> backend optionally applies, queues, blocks, or requires review
  -> all other domains react to the migration result
```

SQL remains optional. It can be shown as an expert preview/export/edit surface, but clients should not be trusted to define final authority. Visual clients submit structured intent; backend code decides whether that intent is valid, what SQL it becomes, what objects are affected, whether it is safe, and where it belongs in the migration lineage.

## Product Mental Model

For end users, the product should feel like:

> Calyph keeps schema changes organized automatically.

Not:

> Calyph forces me to understand a complicated migration workflow.

The migration tree should become the durable, auditable history behind visual work. Most users should interact with friendly concepts such as:

- Pending changes
- Applied changes
- Queued changes
- Needs review
- Applying
- Failed
- Refresh needed

Technical users can open SQL, migration IDs, parent chains, conflict metadata, and rollback details when needed.

## Architectural Principle: Domains Own Meaning, Migrations Own Lineage

### Domain Responsibilities

Schema, table, policy, extension, import, AI, and query domains should understand domain-specific user intent.

Examples:

- Create table
- Add column
- Rename column
- Drop table
- Add index
- Add foreign key
- Add check constraint
- Add unique constraint
- Enable RLS
- Disable RLS
- Force RLS
- Add policy
- Alter policy
- Drop policy
- Install extension
- Create enum
- Alter enum
- Import CSV into new or existing table
- Generate schema from AI/import

These domains should validate intent and compile it into safe backend-generated SQL or structured change plans.

### Migration Responsibilities

The migration domain should own:

- Migration records
- Parent-child lineage
- Active migration chain/tree
- Pending/applied/failed state
- Conflict state
- Validation state
- Apply order
- Apply locks
- Rollback metadata
- Audit metadata
- Generated-by provenance
- Backup association
- Apply/rollback execution
- Conflict resolution actions
- Team-visible history

The migration domain should not become a giant schema compiler. It should receive already-compiled SQL plus structured metadata from domain services.

## Current Integration Direction

The existing backend already contains several important pieces that support this plan:

- A schema builder that compiles visual schema operations into SQL.
- Migration records with version, label, checksum, SQL, applied state, order, parent/series lineage, backup provenance, validation state, conflict state, and metadata.
- Migration provenance values such as manual, diff, AI, auto, and restore.
- Migration SQL validation via rolled-back transactions.
- Conservative conflict detection against pending migrations.
- Conflict resolution strategies such as accept, rebase, skip, and squash.
- Apply-all ordering for pending migrations.
- DDL execution lock/statement timeouts.
- Row-edit presence for table data editing.
- Some schema routes already support saving visual operations as migrations.

The gap is consistency: every schema-changing action should register as a migration, including actions that currently execute directly.

## Non-Negotiable Rule

If an action changes database structure, security shape, database capabilities, or durable schema metadata, it must create a migration record.

This includes both pending and immediately applied changes.

```text
Wrong:
  (legacy) direct execution toggle removed
  all schema changes register migrations

Target:
  always register migration
  apply_mode controls execution behavior
```

## Apply Modes

Every schema-changing action should register a migration first, then choose an apply mode.

Recommended modes:

```text
now
pending
review_required
background
queued
```

### `now`

Register the migration and apply immediately if safe.

Used for safe development workflows or low-risk changes.

### `pending`

Register the migration but do not apply.

Used for production-like flows, review workflows, or team coordination.

### `review_required`

Register the migration but block apply until a user reviews/approves.

Used for risky, destructive, or security-sensitive changes.

### `background`

Register migration and run it asynchronously.

Used for concurrent index builds or other long-running operations.

### `queued`

Register migration and wait because another migration is running or previous migrations must apply first.

## Unified Response Shape

Schema-changing endpoints should eventually return a unified response shape so the frontend stays sane. Status values in this response use the canonical hyphenated wire vocabulary; rollout-era snake_case spellings such as `needs_review` are temporary aliases that clients normalize at the API boundary, not plan vocabulary.

Example:

```json
{
  "status": "applied | pending | queued | blocked | dependency-missing | needs-review | failed | applying | refresh-needed",
  "message": "Column added.",
  "migration": {
    "id": "...",
    "version": "...",
    "label": "Add email to users",
    "parent_id": "...",
    "series_id": "...",
    "applied": true
  },
  "sql": ["..."],
  "affected_objects": [],
  "risk": {
    "level": "safe | normal | risky | destructive | security_sensitive",
    "reasons": []
  },
  "conflicts": [],
  "warnings": [],
  "requires_confirmation": false,
  "extensions_required": []
}
```

The UI can reduce this to simple states:

```text
Applied
Pending
Queued
Needs review
Applying
Failed
Refresh needed
```

## Migration Metadata

Every migration generated from a structured visual action should store metadata beyond raw SQL.

Recommended metadata:

```json
{
  "source_domain": "schema | tables | policy | import | ai | diff | manual | backup",
  "source_action": "add_column",
  "intent": {},
  "affected_objects": [
    {
      "type": "table | column | index | constraint | policy | extension | enum",
      "schema": "public",
      "table": "users",
      "name": "email",
      "operation": "add | alter | drop | rename | enable | disable"
    }
  ],
  "risk_level": "safe | normal | risky | destructive | security_sensitive",
  "risk_reasons": [],
  "base_schema_epoch": 42,
  "extensions_required": [],
  "generated_sql_preview": true,
  "rollback_available": true,
  "confirmation_required": false,
  "created_from_visual_intent": true
}
```

Structured metadata should be preferred over SQL parsing for backend-generated visual actions. SQL parsing remains useful as a fallback for manual SQL, AI SQL, or imported migration SQL.

## Affected Object Tracking

Affected object tracking is essential for conflict detection and UI warnings.

Examples:

### Add Column

```json
[
  { "type": "table", "schema": "public", "name": "users", "operation": "alter" },
  { "type": "column", "schema": "public", "table": "users", "name": "email", "operation": "add" }
]
```

### Add Policy

```json
[
  { "type": "table", "schema": "public", "name": "orders", "operation": "alter_security" },
  {
    "type": "policy",
    "schema": "public",
    "table": "orders",
    "name": "orders_select_own",
    "operation": "add"
  }
]
```

### Install Extension

```json
[{ "type": "extension", "schema": null, "name": "postgis", "operation": "install" }]
```

## Risk Levels

Every migration should be assigned a simple risk level.

```text
safe
normal
risky
destructive
security_sensitive
```

### Safe

Examples:

- Add nullable column
- Add table comment
- Add column comment
- Create table with no dependencies in dev/sandbox

### Normal

Examples:

- Add non-unique index
- Add concurrent index
- Create enum
- Add optional FK in small table

### Risky

Examples:

- Add unique constraint
- Add FK on existing populated table
- Set NOT NULL
- Alter column type
- Add CHECK constraint to existing data
- Add RLS policy that may restrict access

### Destructive

Examples:

- Drop column
- Drop table
- Drop enum
- Rename column used by application code
- Alter type with potential data loss
- Drop constraint relied upon by application logic

### Security Sensitive

Examples:

- Disable RLS
- No-force RLS
- Drop policy
- Install privileged extension
- Change policy roles or expressions

Risk level should drive confirmation, warnings, backup recommendation, and whether immediate apply is allowed.

## Parent ID and Chain Discipline

Parent chaining is one of the most important parts of this feature.

### Desired Invariant

```text
parent_id points to the migration that must be applied immediately before this migration.
```

A migration can be applied only when:

```text
parent_id is null OR parent migration is already applied
```

### Recommended Default Behavior

For collaborative visual work, default to a linear active chain:

```text
M1 -> M2 -> M3 -> M4
```

When creating a migration:

```text
if active chain has a pending tail:
    parent_id = latest pending migration in active chain
else:
    parent_id = latest applied migration in active chain
```

This appends new migrations to the active pending tail by default.

### Branching

Branching should remain possible, but should not happen accidentally for normal visual workflows.

Branch only when:

- User explicitly chooses an alternative branch.
- Backend cannot safely rebase a stale change.
- Conflict severity requires separation.
- AI/manual SQL cannot be confidently mapped to structured intent.
- A recovery workflow needs an isolated lineage.

### Current Concern to Revisit

If implementation currently forks a new series whenever pending migrations already exist, reconsider that default. It is safe but may create too many branches for a collaborative visual product. The more user-friendly default is append-to-tail, with explicit branch creation only when necessary.

## Migration Tree Behavior

The migration tree should show schema history as user-friendly change cards, not just SQL rows.

Example card:

```text
✓ Create table customers
  Source: Visual schema editor
  Applied: May 12, 2026
  Objects: public.customers
  Includes:
    - 6 columns
    - primary key
    - 2 indexes
    - RLS enabled
```

Another example:

```text
○ Add policy customers_select_own
  Source: Visual policy editor
  Status: Pending review
  Risk: Security-sensitive
```

Another example:

```text
⚠ Drop column legacy_code
  Source: Table editor
  Status: Requires confirmation
  Risk: Destructive
```

SQL should be available as an optional tab.

## Conflict Taxonomy

Not all conflicts are equal. Treat conflicts by class and severity.

### Data-Data Conflict

Two users edit the same row or overlapping row set.

Solution:

- Use row-edit presence for intent-level collaboration.
- Use DB-level row conflict/stale checks as authoritative fallback.
- Do not register data edits as schema migrations.

### Schema-Schema Conflict

Two users edit the same table/object schema.

Examples:

- Both add or alter columns on `users`.
- One renames a table while another adds an index to it.
- One drops a policy while another alters the same policy.

Solution:

- Register both migrations.
- Detect overlapping affected objects.
- Append, warn, block, or require review depending on severity.

### Pending Migration vs New Schema Edit

A table has pending schema changes and another user edits the same table.

Solution:

- Show pending changes when opening the table/schema editor.
- If new change depends on pending change, chain after it.
- If new change conflicts, mark as needs review.
- If independent, allow registration but preserve order.

### Apply-Order Conflict

A user tries to apply a migration while earlier pending migrations exist.

Solution:

- Block out-of-order apply by default.
- Offer apply-all-before-this or queue-after-pending.
- Allow force only for privileged users with explicit reason.

### Running Migration Conflict

A migration is currently applying and another user registers or applies work.

Solution:

- Allow new migration registration.
- Block or queue new apply attempts.
- Show connection-level “migration applying” status.
- Use a migration apply lease.

### Data Editing vs Schema Applying

A user edits data while another applies schema changes to the same table.

Solution:

- Low-risk schema changes can proceed with notifications.
- Risky/destructive/security-sensitive changes require warning or confirmation when active row edits exist.
- Applied migrations should trigger schema epoch changes and frontend refresh.

### Stale Frontend Schema Conflict

A user submits a schema/data action based on an older schema view.

Solution:

- Add schema epoch/versioning.
- Frontend sends base schema epoch with requests.
- Backend rejects or warns if epoch changed.

## Conflict Severity Levels

### Level 0: Informational

Examples:

- Another user is editing rows in the same table.
- Pending migration touches same table but unrelated object.

Behavior:

- Allow registration.
- Allow apply for safe changes.
- Show warnings.

### Level 1: Requires Ordering

Examples:

- New migration depends on a pending migration.
- Add index on a column created by a pending migration.

Behavior:

- Auto-chain after dependency.
- Queue apply until parent is applied.

### Level 2: Requires Review

Examples:

- Two migrations alter the same column.
- One migration renames a table while another modifies it.
- RLS policy changes overlap.

Behavior:

- Register migration.
- Block apply until reviewed/resolved.

### Level 3: Hard Block

Examples:

- Migration is currently running and user tries another apply.
- Parent migration is not applied.
- SQL validation failed.
- User lacks privileges.
- Destructive/security-sensitive operation lacks confirmation.

Behavior:

- Do not apply.
- Return clear action options.

## Conflict Resolution Strategies

Existing and planned conflict resolution strategies should map to user-friendly UI labels.

### Accept

Backend meaning:

- Clear conflict flag after manual review.

User-facing label:

- “I reviewed this. Allow this order.”

Use when:

- Conflict is conservative/false positive.
- Team confirms migrations are safe sequentially.

### Rebase

Backend meaning:

- Move migration after another pending migration.

User-facing label:

- “Move after another change.”

Use when:

- Migration was based on stale order.
- Another pending migration must come first.

### Skip

Backend meaning:

- Mark migration as applied without executing SQL.

User-facing label:

- “Mark as already handled.”

Use when:

- Change was applied externally.
- Migration is obsolete.

### Squash

Backend meaning:

- Merge one pending migration's SQL into another and remove the separate record.

User-facing label:

- “Merge changes together.”

Use when:

- Multiple small compatible changes should become one migration.

### Future: Split

Backend meaning:

- Split a migration into smaller migrations when only part of it conflicts.

User-facing label:

- “Split safe changes from conflicting changes.”

Use when:

- One migration touches multiple objects and only one object conflicts.

Example:

```text
M1:
  - add column to users
  - add index to orders

Conflict only affects users.

Split into:
  M1a users change
  M1b orders change
```

## Apply Policy

Default apply policy should be strict and orderly.

### Rule: One Apply Per Connection

Only one migration can apply against a connection at a time.

### Rule: Parent Must Be Applied

A migration cannot apply until its parent is applied.

### Rule: Apply Active Chain in Order

If `M2` and `M3` are pending, do not allow casual application of `M3` before `M2`.

### Rule: Apply-All Preflight

Before applying all pending migrations:

- Check validation failures.
- Check conflicts.
- Check apply lock.
- Check parent chain.
- Check privileges.
- Check destructive confirmations if required.

Do this before touching the target database.

### Rule: Force Apply Is Exceptional

Force apply should:

- Be restricted to privileged users.
- Require explicit confirmation.
- Require a reason.
- Be logged in metadata.
- Broadcast/notify the team.
- Optionally require backup for destructive changes.

Example metadata:

```json
{
  "force_applied": true,
  "reason": "Hotfix approved by admin",
  "user_id": "...",
  "forced_at": "..."
}
```

## Application-Level Leases and Presence

Database locks are necessary but not sufficient. The app also needs lightweight coordination primitives.

### Row Edit Lease

Already conceptually exists.

Purpose:

```text
A user is editing this row.
```

Used for:

- Data-edit collaboration.
- Warning before risky schema apply.

### Schema Edit Lease

Future recommended addition.

Purpose:

```text
A user is visually editing this table/schema object.
```

Key shape:

```text
schema_edit_lock:{workspace_id}:{connection_id}:{schema}:{object_type}:{object_name}
```

Behavior:

- TTL-based, renewed while editor is open.
- Advisory by default.
- Shows presence: “Aisha is editing this table schema.”
- Does not hard-block unless desired for high-risk edits.

### Migration Apply Lease

Recommended for v1.

Purpose:

```text
A migration is currently applying on this connection.
```

Key shape:

```text
migration_apply_lock:{workspace_id}:{connection_id}
```

Behavior:

- Blocks other migration apply attempts.
- Allows migration registration.
- Queues or marks new migrations pending.
- Includes TTL/fail-safe cleanup.
- Should store migration ID, user ID, started_at, and status.

## Schema Epoch / Versioning

Add a schema epoch per connection, and optionally per table.

Example:

```text
connection_schema_epoch = 42
table_schema_epoch(public.users) = 18
```

Behavior:

- Increment after successful schema migration apply.
- Frontend receives epoch when loading schema/table editor.
- Frontend sends base epoch on schema-changing requests and possibly data writes.
- Backend rejects or warns if epoch is stale.

Response example:

```json
{
  "code": "STALE_SCHEMA",
  "message": "This table changed since you opened it. Refresh before saving.",
  "current_schema_epoch": 43,
  "client_schema_epoch": 42
}
```

This protects against users submitting changes from stale UI.

## Scenario Playbook

### Scenario 1: One User Edits Data While Another Edits Schema

Example:

- User A edits rows in `customers`.
- User B adds a nullable column to `customers`.

Recommended behavior:

- Register migration.
- Check active row locks.
- If safe, apply and broadcast refresh.
- If risky/destructive/security-sensitive, require confirmation and show active edit warning.

Examples:

| Change                              | Active row edits | Behavior              |
| ----------------------------------- | ---------------: | --------------------- |
| Add nullable column                 |              yes | allow, notify/refresh |
| Add comment                         |              yes | allow                 |
| Add index concurrently              |              yes | allow/background      |
| Add NOT NULL column without default |           yes/no | review/block          |
| Drop column                         |              yes | warn/confirm          |
| Rename column                       |              yes | warn/confirm          |
| Alter column type                   |              yes | warn/confirm          |
| Enable restrictive RLS              |              yes | warn/confirm          |

### Scenario 2: Two Users Edit Same Table Schema

Example:

- User A adds `email` to `users`.
- User B adds `phone` to `users`.

Recommended behavior:

- Register both migrations.
- Append B after A if compatible.
- Mark B as needs review if overlapping/conflicting.
- Offer queue, review, cancel, or squash if appropriate.

### Scenario 3: Pending Migration Exists and Another User Edits Related Table

Example:

- Pending M1 adds `email` to `users`.
- User B opens `users` and tries to add a unique constraint on `email`.

Recommended behavior:

- Show pending changes for `users` when editor opens.
- Detect that B's change depends on M1.
- Register B's migration after M1.
- Do not apply B until M1 is applied.

### Scenario 4: User Wants Immediate Apply While Earlier Migrations Are Pending

Example:

- M1 pending.
- M2 pending.
- User creates M3 and clicks apply now.

Recommended behavior:

- Block applying M3 out of order.
- Offer:
  - Apply all previous first.
  - Queue after pending.
  - Open migration tree.
  - Privileged force flow, if allowed.

### Scenario 5: Migration Running While Another User Pushes Work

Example:

- User A starts long-running migration.
- User B adds another schema change.

Recommended behavior:

- Allow B's migration registration.
- Block or queue B's apply.
- Return message: “Your change was saved and queued. Another migration is currently applying.”
- Show running migration banner.

### Scenario 6: Parent ID Chain Preservation

Recommended behavior:

- Always assign parent ID from active chain tail.
- Do not allow applying child before parent.
- Rebase changes by updating parent/order intentionally.
- Do not auto-fork unless necessary or user chooses branch.

### Scenario 7: User Edits Schema From Stale Editor

Example:

- User opens table editor at epoch 42.
- Another migration applies and moves epoch to 43.
- User submits schema change based on epoch 42.

Recommended behavior:

- Reject or return needs-refresh warning.
- Allow user to review against current schema.

### Scenario 8: Pending Migration Drops Column and User Edits Data in That Column

Recommended behavior:

- Table UI should show pending destructive change.
- If apply begins, active edits involving that column should be invalidated or warned.
- Final save should check schema epoch and fail if stale.

### Scenario 9: Two Pending Migrations Create Same Index Name

Recommended behavior:

- Same-object conflict by index name.
- Block apply or suggest rename if backend can safely rewrite.

### Scenario 10: Two Users Add Same Column Name With Different Types

Recommended behavior:

- Hard conflict.
- Require review/cancel/rebase.

### Scenario 11: Two Users Add Same Column Name With Same Type

Recommended behavior:

- Treat as likely duplicate.
- Suggest squash, skip duplicate, or accept one.

### Scenario 12: Table Rename Plus FK/Index Against Old Name

Recommended behavior:

- Conflict requiring rebase.
- If both migrations have structured intent, backend may rewrite dependent migration to new table name after review.

### Scenario 13: Migration Applies Successfully But Frontend Shows Old Schema

Recommended behavior:

- Broadcast schema changed and migration applied events.
- Increment schema epoch.
- Force metadata refresh before next write.

### Scenario 14: Migration Fails Halfway

Recommended behavior:

- Apply inside transaction where possible.
- Roll back DB changes.
- Mark migration failed with error.
- Keep migration available for edit/retry/delete flow.

### Scenario 15: Migration Has No Rollback SQL

Recommended behavior:

- Allow apply if risk is accepted.
- Mark rollback as manual/unavailable.
- Rollback endpoint should refuse automatic rollback and explain manual rollback is required.

### Scenario 16: Apply-All Hits Conflict

Recommended behavior:

- Preflight conflicts before applying any migration.
- Stop before touching database.
- Show conflicted migrations and resolution options.

### Scenario 17: Extension Install Conflicts

Example:

- One user installs `postgis`.
- Another user creates geometry column depending on `postgis`.

Recommended behavior:

- Register extension install migration.
- Chain dependent geometry-column migration after extension migration.
- If extension install is pending, dependent migration is blocked until parent applies.

### Scenario 18: Policy/RLS Conflicts

Examples:

- One migration disables RLS.
- Another adds a policy.
- Another forces RLS.

Recommended behavior:

- Treat as security-sensitive same-table security conflict.
- Require review.
- Prefer explicit ordering:
  - enable RLS
  - add policies
  - force RLS
- Disabling/no-force/drop policy should require confirmation.

### Scenario 19: Import Workflow Requires Schema Change

Examples:

- CSV contains a column not in table.
- CSV looks like a new table.

Recommended behavior:

- Import domain suggests schema changes.
- Schema changes register as migrations.
- Data import runs only after required schema migrations apply.

### Scenario 20: AI Generates Schema or Migration

Recommended behavior:

- AI can propose structured intent or SQL.
- Backend validates/compiles/verifies.
- Migration registers with `generated_by = ai` or equivalent metadata.
- AI never bypasses backend validation or conflict checks.

## Domain Integration Plan

### Schema Domain

Schema domain should compile visual DDL intent into SQL and metadata.

It should cover:

- Tables
- Columns
- Indexes
- Constraints
- RLS
- Policies
- Enums
- Comments
- Extension-dependent types/indexes

Every schema-changing route should call shared migration registration instead of directly mutating the database without migration history.

### Migration Domain

Migration domain should provide shared services for:

- Registering migration from compiled change plan.
- Validating SQL.
- Detecting conflicts.
- Assigning parent/series.
- Enforcing apply order.
- Applying migrations.
- Rolling back migrations.
- Resolving conflicts.
- Managing apply leases.
- Emitting lifecycle events.

### Tables Domain

Tables domain is primarily data plane. Row inserts/updates/deletes are not schema migrations.

But table UI should integrate with migrations when users trigger schema work from table context:

- Add column from table grid.
- Add unique constraint after duplicate review.
- Add index based on slow filtering.
- Create table from import.
- Add missing import columns.

Tables should also display pending schema changes for currently viewed table and react to schema epoch changes.

### Import Domain

Import should remain data-oriented but can propose schema changes.

Future workflow:

```text
Import file
  -> infer columns/types
  -> compare target table
  -> propose schema migration if needed
  -> apply/queue migration
  -> import rows after schema ready
```

### Policy/RLS Domain

Policy/RLS changes are security-sensitive schema changes.

They should:

- Register migrations automatically.
- Store visual policy AST metadata.
- Require confirmation for security-decreasing operations.
- Update policy metadata after migration apply.

Future improvement:

- Add post-apply hook so policy metadata is updated after migration applies, not only after direct execution.

### Extension Domain

Extension installation/removal should be migration-registered.

Extension-dependent schema changes should depend on extension migrations.

Example:

```text
M1: CREATE EXTENSION postgis
M2: ADD COLUMN location geometry(Point, 4326)
```

M2 must depend on M1 if PostGIS is not already installed.

### Query / SQL / AI Domain

Manual SQL and AI SQL should still go through migration registration.

Modes:

- Manual SQL -> generated_by manual
- AI SQL -> generated_by ai
- Schema diff -> generated_by diff
- Visual editor -> generated_by auto/visual

All modes should validate, conflict-check, and register into migration lineage.

### Backups Domain

Backups should integrate with risky/destructive migrations.

Recommended behavior:

- Destructive migrations recommend or require backup.
- Migration metadata stores backup ID and restore provenance (`backup_id`, `restore_session_id`, `restore_backup_id`, `generated_by=restore`).
- Rollback flow can reference backup if down SQL is unavailable or unsafe, and should store `rollback_unavailable_reason` for explicit fallback handling.

## Shared Backend Service Proposal

Introduce a shared internal service, conceptually:

```python
register_schema_change(
    *,
    db,
    connection_id,
    workspace_id,
    label,
    source_domain,
    source_action,
    intent,
    sql_statements,
    down_sql=None,
    affected_objects=None,
    risk_level="normal",
    risk_reasons=None,
    extensions_required=None,
    base_schema_epoch=None,
    apply_mode="pending",
    confirmation=None,
)
```

Responsibilities:

1. Validate connection and write permissions.
2. Validate schema epoch if provided.
3. Check migration apply lease.
4. Check pending migrations and affected objects.
5. Detect conflicts and severity.
6. Assign parent ID and series.
7. Store migration with metadata.
8. Optionally apply immediately if allowed.
9. Return unified response.
10. Emit events.

This should replace router-local ad hoc migration save helpers over time.

## Post-Apply Events and Hooks

After successful migration apply, emit events such as:

```text
migration_applied
schema_changed
table_schema_epoch_changed
policy_metadata_refresh_required
connection_capabilities_changed
```

Consumers:

- Schema domain refreshes introspection/cache.
- Tables domain refreshes columns and table metadata.
- Policy domain updates visual policy metadata.
- Extension domain refreshes capability catalog.
- Notifications domain informs team.
- Activity/audit timeline records the event.
- Frontend invalidates stale views.

## Confirmation Requirements

Require explicit confirmation for:

- Drop table
- Drop column
- Drop enum
- Alter column type with data-loss risk
- Set NOT NULL on existing column
- Add unique constraint on populated table
- Add FK/check constraint to populated table
- Disable RLS
- No-force RLS
- Drop policy
- Install privileged extension
- Apply while active row edits exist for risky operation
- Force apply
- Skip migration

Confirmation should be server-side, token-bound, and tied to the exact SQL/change plan preview.

## Background Execution

Some operations should not run synchronously:

- Concurrent index builds
- Large table constraint validation
- Large data backfill migrations
- Heavy extension operations

Background migration execution should still:

- Register migration first.
- Acquire apply lease.
- Update status.
- Broadcast progress/completion/failure.
- Respect parent chain.
- Record errors.

Future background transitions should reuse canonical schema-change statuses (`queued`, `applying`, `failed`, `applied`) and carry detailed background reason codes separately.

## Future Schema Simulation

Not required for v1, but useful later.

Future capability:

```text
live_schema + pending migration chain -> pending_head_schema
```

Benefits:

- Let users edit against the future schema.
- Detect dependencies more accurately.
- Show “after all pending changes, table will look like this.”
- Validate migrations against projected schema.

V1 can use simpler same-object pending detection plus chain ordering.

## Future Branch Management

Keep context for future branching, but avoid making it central in v1.

Future branch features:

- Create migration branch intentionally.
- Switch active migration series.
- Compare branches.
- Merge/squash branch into active chain.
- Archive abandoned pending branches.
- Branch-aware UI.

Default v1 should remain linear append-to-tail.

## Future Approval Workflow

For teams and production environments:

- Require approval for risky/destructive/security-sensitive migrations.
- Role-based apply permissions.
- Review comments.
- Scheduled apply windows.
- Required backup before destructive apply.
- Audit who approved and who applied.

## Future Deployment Promotion

Eventually, migration tree can support promotion across environments:

```text
dev -> staging -> production
```

Requirements:

- Export migration bundle.
- Apply same migration versions in target environment.
- Detect drift before promotion.
- Block promotion if target schema diverged.
- Preserve parent/version lineage.

## Future AI Assistance

AI can help without becoming authority.

Useful AI tasks:

- Explain migration in plain English.
- Suggest indexes.
- Suggest RLS policies.
- Generate schema from CSV/import.
- Generate rollback SQL draft.
- Name migrations.
- Group/squash small compatible changes.
- Explain conflicts.
- Recommend rebase/squash/accept.
- Risk-score changes.

Rules:

- AI output is draft only.
- Backend validates everything.
- AI never bypasses permission, conflict, or apply checks.
- AI-generated migrations store AI provenance.

## V1 Implementation Scope

The lean useful v1 should include:

1. Every schema-changing action registers a migration.
2. New migrations append to active migration chain by default.
3. Parent must be applied before child applies.
4. Only one migration applies per connection at a time.
5. Applying out of order is blocked.
6. Same-object pending migrations produce warning/block/review state.
7. Store affected objects and risk level in migration metadata.
8. Add schema epoch and stale-schema detection.
9. Show pending object changes in table/schema screens.
10. Return unified schema-change response.
11. Broadcast post-apply refresh events.
12. Keep advanced branch/merge/schema-simulation features documented but deferred.

## Explicit Non-Goals for V1

Avoid overbuilding:

- Perfect semantic conflict detection.
- Full future-schema simulation.
- Complex branch UI.
- Hard schema edit locks everywhere.
- Complex merge editor.
- Full deployment promotion.
- Full approval workflow.
- AI-driven automatic conflict resolution.

These can come later after the core migration registration and chain discipline are stable.

## Recommended Implementation Order

### Phase 1: Foundation

- Introduce shared schema-change registration service.
- Store `source_domain`, `source_action`, `affected_objects`, `risk_level`, `base_schema_epoch` in migration metadata.
- Add unified response shape.
- Add migration apply lease.

### Phase 2: Route Integration

- Convert create table to always register migration.
- Convert add/alter/drop column to always register migration.
- Convert indexes to always register migration.
- Convert FK/check/unique constraints to always register migration.
- Convert RLS/policies to always register migration.
- Convert enum and extension changes to always register migration.

### Phase 3: Chain and Conflict Rules

- Change default parent behavior to append to active pending tail.
- Enforce parent-applied-before-child-apply.
- Enforce active-chain apply order.
- Add same-object conflict severity.
- Add pending affected-object lookup.

### Phase 4: Collaboration Signals

- Add schema epoch/versioning.
- Return pending migrations for table/schema detail endpoints.
- Add schema edit advisory presence if needed.
- Integrate row-edit presence warnings for risky schema apply.

### Phase 5: Post-Apply Integration

- Broadcast schema/migration/table refresh events.
- Update policy metadata after migration apply.
- Refresh extension capabilities after extension migrations.
- Notify users of apply success/failure.

### Phase 6: Future Enhancements

- Schema simulation against pending chain.
- Branch UI.
- Approval workflows.
- Deployment promotion.
- AI conflict explanation and migration grouping.
- Split migration strategy.

## Success Criteria

This feature is successful when:

- No schema-changing visual action can bypass migration history.
- Team members can see pending changes affecting the object they are editing.
- Migration parent chain remains orderly.
- Applying out of order is prevented by default.
- Concurrent apply attempts are blocked or queued.
- Same-object conflicts are detected before apply.
- Risky/destructive/security-sensitive changes require review or confirmation.
- Frontend remains simple and state-driven.
- SQL remains optional and transparent.
- Backend remains zero-trust and authoritative.

## Guiding Product Balance

Avoid both extremes:

```text
Bad extreme 1:
Visual schema editor mutates DB directly and migrations are separate.

Bad extreme 2:
Every visual action becomes a heavy migration ceremony users must understand.

Target:
Every schema change is automatically migration-registered, while the UI stays simple and exposes complexity only when needed.
```

This balance supports the platform's ultimate goal: visual-first database development that remains safe, auditable, collaborative, and backend-verified.
