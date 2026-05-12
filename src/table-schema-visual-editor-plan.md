# Visual table and schema editor product plan

## 1. North star

The product goal is to make a table the primary workspace for database work.

A user should be able to:

- create a production-ready PostgreSQL table visually;
- define columns, constraints, indexes, row-level security, and policies before applying changes;
- inspect and edit row data from the same table workspace;
- inspect and edit table structure from a dedicated schema tab;
- preview generated SQL without being required to author raw SQL;
- save supported schema/security operations as migrations when team workflow requires review;
- understand table structure and policy behavior through human-readable and AI-assisted explanations.

The guiding principle is:

> Visual first, SQL transparent, backend authoritative.

This means:

- the UI captures user intent through structured forms, builders, toggles, and menus;
- policy and expression logic is represented as AST JSON, not user-authored SQL strings;
- the backend validates structured payloads and generates SQL;
- generated SQL can be shown as an optional preview/review artifact;
- PostgreSQL remains authoritative for actual table, schema, RLS, and policy state;
- metadata only helps with visual round-tripping and must not replace database introspection.

---

## 2. Route and information architecture direction

### 2.1 Canonical table workspace

The canonical table workspace should be:

```txt
/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]
```

The table page should own both row-data work and table-structure work.

### 2.2 Current schema page treatment

For this planning phase, turn blindsight to the current schema page implementation.

Do not let the existing schema page limit the creativity or structure of the new table workspace. The current schema page can remain as-is until a later routing/product decision is made.

Future decision points for the current schema area:

- keep database-wide schema tools where they are;
- move database-wide schema tools under Tables, Migrations, or Advanced Tools;
- redirect table-specific schema routes to the table workspace;
- deprecate or rebuild table-specific schema pages once the table Schema tab is complete.

No immediate change is required for existing schema routes.

---

## 3. Table page structure

The table page should have two top-level tabs:

```txt
Table page
├── Data
└── Schema
```

### 3.1 Data tab

The Data tab is the current row/table experience.

It should support:

- row browsing;
- row search;
- filters;
- sorting;
- pagination;
- insert row;
- edit row;
- inline cell editing where supported;
- delete row;
- bulk delete;
- row locks;
- hidden columns;
- pinned columns;
- column resizing/reordering if available;
- undo row operation where supported;
- import/export table workflows where appropriate.

This tab is about records and values, not schema structure.

### 3.2 Schema tab

The Schema tab is the table structure, security, governance, and lifecycle workspace.

It should not contain a nested Data section. Data under Schema was a typo and should not be included.

The Schema tab should contain:

```txt
Schema
├── Overview
├── Columns
├── Relationships
├── Constraints
├── Indexes
├── Policies
├── Permissions
├── Activity / Migrations
└── Settings
```

The Schema tab should use the tab design component for subnavigation and should support icons where useful. If an icon-only control is used, it must include accessible labels and tooltips.

---

## 4. Schema tab sections

### 4.1 Overview

Add a Schema Overview section.

Purpose:

- orient the user before they enter detailed editors;
- summarize important table state;
- surface security and migration status at a glance;
- provide an entry point for AI explanations.

Suggested overview content:

- schema name;
- table name;
- table kind: table, view, or materialized view;
- table comment/description;
- row estimate;
- column count;
- primary key summary;
- foreign key count;
- relationship summary;
- unique constraint count;
- check constraint count;
- index count;
- RLS enabled/disabled;
- force RLS enabled/disabled;
- policy count;
- database-managed policy count;
- visually editable policy count;
- last migration touching the table, if known;
- pending migration count touching the table, if known;
- warnings/health checks returned by backend when available.

### 4.2 Columns

The Columns section is the visual column editor.

It should support:

- add column;
- edit column settings;
- rename column;
- change column type;
- set nullable/not nullable;
- set default;
- drop default;
- set or edit comment;
- mark as primary key where valid;
- mark as unique where valid;
- add or edit simple check constraint where valid;
- add or edit foreign key where valid;
- drop column with confirmation;
- preview generated SQL;
- apply now;
- save as migration where supported.

Column settings should include:

- name;
- type;
- nullable;
- default;
- primary key;
- unique;
- check;
- foreign key;
- comment/description;
- extension-dependent type metadata where needed, such as vector dimensions.

UX guidance:

- use quick actions for common edits;
- use a drawer or modal for full column settings;
- show dependency warnings before risky changes;
- if a column is referenced by an index, constraint, foreign key, or policy, surface that dependency before rename/drop/type-change actions.

### 4.3 Relationships

The Relationships section is for table connections.

It should support:

- list outgoing foreign keys;
- list referenced tables;
- list referenced columns;
- list delete/update actions;
- add foreign key;
- edit foreign key behavior where supported;
- drop foreign key with confirmation;
- show reverse references when backend supports them;
- navigate to related table pages;
- preview generated SQL;
- apply now;
- save as migration where supported.

Foreign keys may also appear in Constraints, but Relationships should present them in a relationship-first way.

### 4.4 Constraints

The Constraints section is for correctness rules.

It should support:

- primary key;
- composite primary key;
- unique constraints;
- multi-column unique constraints;
- check constraints;
- foreign keys when shown from a constraints perspective;
- add constraint;
- edit constraint where supported;
- drop constraint with confirmation;
- preview generated SQL;
- apply now;
- save as migration where supported.

Constraint guidance:

- explain that constraints protect correctness;
- distinguish constraints from indexes;
- allow column-level shortcuts while keeping this section as the advanced editor;
- validate dependencies before destructive operations.

### 4.5 Indexes

The Indexes section is for performance and access-path design.

It should support:

- regular indexes;
- unique indexes;
- partial indexes;
- vector indexes;
- index method selection, driven by backend capabilities;
- extension requirements;
- add index;
- drop index with confirmation;
- generated SQL preview;
- apply now;
- save as migration where supported;
- concurrent build option only where applicable.

Index guidance:

- explain that indexes improve reads, filters, joins, and policy checks;
- warn when a foreign key column has no useful index;
- warn when an RLS ownership/tenant column used in policies has no useful index;
- do not offer concurrent index builds in contexts where PostgreSQL/backend cannot support them, such as a transaction-bound create-table bundle.

### 4.6 Policies

The Policies section is for row-level security policy management.

It should support:

- policy capability discovery before rendering builder options;
- RLS enabled/disabled status;
- force RLS enabled/disabled status;
- enable RLS;
- disable RLS with confirmation when applying immediately;
- force RLS;
- no-force RLS with confirmation when applying immediately;
- list policies;
- show policy source: visual editor or database-managed;
- create policy;
- alter policy;
- rename policy;
- update roles;
- update `USING` expression;
- update `WITH CHECK` expression;
- drop policy with confirmation;
- group policies by command: SELECT, INSERT, UPDATE, DELETE, ALL;
- show mode: PERMISSIVE or RESTRICTIVE;
- show roles;
- show database expression text;
- show visual AST where available;
- show metadata hash/timestamps where available;
- preview generated SQL;
- apply now;
- save as migration where supported.

Policy creation should be command-first and role-aware:

```txt
New policy
├── Operation
│   ├── SELECT
│   ├── INSERT
│   ├── UPDATE
│   ├── DELETE
│   └── ALL
├── Mode
│   ├── PERMISSIVE
│   └── RESTRICTIVE
├── Roles
├── Template or blank policy
└── Conditions
    ├── USING
    └── WITH CHECK
```

Policy UX rules:

- SELECT and DELETE policies use `USING` only;
- INSERT policies use `WITH CHECK` only;
- UPDATE and ALL policies may use either or both;
- explain that UPDATE `USING` controls which existing rows can be updated;
- explain that UPDATE `WITH CHECK` controls what updated rows are allowed to become;
- avoid raw SQL text boxes as the primary workflow;
- show generated SQL as preview only;
- show database-managed policies as view-only or limited-edit until safe visual round-tripping exists;
- allow drop with confirmation where backend supports it.

### 4.7 Permissions

The Permissions section is for table-level access visibility and role/capability context.

It should eventually support:

- table-level grants overview;
- role access overview;
- current connection role;
- read-only/write capability warnings;
- missing privilege warnings;
- table owner/role context where available;
- distinction between table-level grants and row-level policies.

Initial version can be read-only insight if full GRANT/REVOKE management is not ready.

Guidance:

- Policies are row-level rules;
- Permissions are table/role-level access and capability information;
- avoid overlapping labels that make users think a table grant is the same as an RLS policy.

### 4.8 Activity / Migrations

The Activity / Migrations section is for lifecycle and audit context.

It should support:

- migrations that touched the table;
- pending migrations that include table changes;
- visual operations saved as migrations;
- applied/rolled-back migration state;
- last schema change where available;
- recent table DDL activity where available;
- links to migration details;
- warnings when a saved migration has not yet been applied.

Backend work is expected to enforce stronger migration/dependency/staged-change behavior. The frontend should consume that information when available.

### 4.9 Settings

Settings is the table-level configuration and danger-zone area.

It should support:

- rename table;
- table comment/description;
- export table schema;
- possibly move table to schema in a future version;
- drop table with confirmation;
- danger-zone presentation for destructive actions.

Settings should keep destructive table-wide actions away from normal editing surfaces.

---

## 5. Create Table visual builder

Create Table should be a complete visual builder for production-ready tables.

Recommended structure:

```txt
Create Table
├── Basics
├── Columns
├── Constraints
├── Indexes
├── Security
└── Review
```

Future template support should be added before or alongside Basics, but not required for the current build.

### 5.1 Basics

Basics should include:

- schema;
- table name;
- description/comment.

Possible future additions:

- table kind;
- starter template;
- naming conventions;
- ownership model;
- tenant/workspace model.

### 5.2 Columns

Columns should include:

- name;
- type;
- nullable;
- default;
- primary key;
- unique;
- check;
- foreign key;
- comment/description;
- extension-specific type settings where required.

The Columns step defines the available references for constraints, indexes, and policies.

If a user renames or removes a column, dependent constraints, indexes, and policies should be marked invalid until updated.

### 5.3 Constraints

Constraints should include:

- primary key;
- composite primary key;
- unique constraints;
- multi-column unique constraints;
- check constraints;
- foreign keys.

Column-level toggles may create simple constraints, while this step provides the full editor.

### 5.4 Indexes

Indexes should include:

- regular indexes;
- unique indexes;
- partial indexes;
- vector indexes;
- method selection;
- extension requirements;
- backend-supported options;
- concurrent build option only where applicable.

For create-table bundles, do not offer index options the backend cannot execute safely in the bundle.

### 5.5 Security

Security should include:

- enable Row Level Security;
- force Row Level Security;
- policies grouped by command:
  - SELECT policies;
  - INSERT policies;
  - UPDATE policies;
  - DELETE policies;
  - ALL policies where supported.

The Security step should use the same policy AST builder as the table Schema tab.

Security should include approachable policy templates where available, such as:

- users can read their own rows;
- users can insert rows owned by themselves;
- workspace members can access rows in their workspace;
- admins can manage all rows;
- public read;
- deny all by default.

Templates are a future plan and should be documented but do not need to block the current implementation.

### 5.6 Review

Review should include:

- human-readable summary;
- AI explanation;
- warnings/health checks;
- optional SQL preview;
- generated SQL copy action;
- create/apply button;
- save as migration where supported.

Review summary should cover:

- target schema;
- table name;
- column count;
- primary key;
- foreign keys;
- unique constraints;
- check constraints;
- indexes;
- RLS status;
- force RLS status;
- policy count;
- migration mode if selected.

Review warnings may include:

- table has no primary key;
- RLS enabled but no policies defined;
- SELECT policy missing for expected read access;
- INSERT policy missing `WITH CHECK`;
- UPDATE policy missing `WITH CHECK` where relevant;
- ownership/tenant policy column has no index;
- foreign key column has no index;
- nullable column used in ownership/security policy;
- duplicate unique constraint and unique index intent;
- partial index predicate references invalid column;
- policy references deleted/renamed column;
- extension required for selected type or index method.

Backend work is expected to enforce warnings, staged changes, dependency checks, and migration-related behavior. The frontend should display those results rather than inventing authoritative decisions.

---

## 6. Expression AST system

Expressions should use AST JSON, operands, and operators.

This is required for safe visual authoring and backend validation.

### 6.1 Expression consumers

The AST system should support:

- RLS policy `USING` expressions;
- RLS policy `WITH CHECK` expressions;
- check constraints;
- partial index predicates;
- future generated columns;
- future computed expressions;
- future policy templates.

### 6.2 Operand kinds

Supported operand kinds should include:

- column;
- literal;
- auth uid;
- auth JWT claim;
- current user;
- current role.

Conceptual examples:

```json
{ "kind": "column", "column": "owner_id" }
```

```json
{ "kind": "literal", "value": "active" }
```

```json
{ "kind": "auth_uid" }
```

```json
{ "kind": "auth_jwt_claim", "claim": "workspace_id" }
```

### 6.3 Operators

Supported operators should include:

- `AND`;
- `OR`;
- `NOT`;
- `=`;
- `!=`;
- `>`;
- `>=`;
- `<`;
- `<=`;
- `IS NULL`;
- `IS NOT NULL`;
- `IN`.

### 6.4 Builder behavior

The expression builder should:

- be visual-first;
- avoid raw SQL as primary input;
- show a generated SQL preview where useful;
- limit nesting depth according to backend capabilities;
- restrict operators and operands according to context;
- validate invalid references before submission;
- let the backend remain authoritative;
- preserve AST metadata for round-tripping when possible.

### 6.5 Example policy expression

```json
{
  "operator": "=",
  "left": { "kind": "column", "column": "owner_id" },
  "right": { "kind": "auth_uid" }
}
```

### 6.6 Example grouped expression

```json
{
  "operator": "AND",
  "left": {
    "operator": "=",
    "left": { "kind": "column", "column": "workspace_id" },
    "right": { "kind": "auth_jwt_claim", "claim": "workspace_id" }
  },
  "right": {
    "operator": "IN",
    "left": { "kind": "column", "column": "status" },
    "right": [
      { "kind": "literal", "value": "draft" },
      { "kind": "literal", "value": "published" }
    ]
  }
}
```

---

## 7. AI explanation feature

Add AI explanation for current schema and selected schema segments.

The AI should be shown the SQL representation of the current page/segment, not the UI state as the primary evidence.

### 7.1 AI explanation goals

AI should help users understand:

- what the current table schema means;
- what a selected schema segment does;
- how columns, constraints, indexes, and policies relate;
- whether important security/performance/correctness concerns exist;
- what generated SQL will do before the user applies it.

AI should explain, summarize, and warn. It should not silently make authoritative database decisions.

### 7.2 Explanation scopes

Supported explanation scopes should include:

- full table schema;
- overview;
- columns;
- relationships;
- constraints;
- indexes;
- policies;
- permissions;
- activity/migrations;
- settings/danger-zone changes;
- create-table review;
- pending changes review;
- generated SQL preview.

The user should be able to select which segment to explain.

### 7.3 AI input contract

AI input should include:

- scope selected by user;
- SQL for the selected scope or full page;
- PostgreSQL version when known;
- relevant schema/table metadata;
- relevant backend warnings;
- user intent, if provided;
- safety mode indicating that AI is explaining and not executing.

The preferred source for AI reasoning is SQL generated/introspected for the page or selected segment.

### 7.4 Ordered AI response format

AI responses should be ordered and predictable.

Recommended response shape:

```txt
1. Summary
2. What this SQL/schema segment does
3. Important objects involved
4. Relationships and dependencies
5. Security implications
6. Performance implications
7. Risks or warnings
8. Suggested next actions
9. Confidence / assumptions
```

For policy explanations, use:

```txt
1. Policy summary
2. Command affected
3. Roles affected
4. USING behavior
5. WITH CHECK behavior
6. Who can access or change rows
7. Security risks
8. Suggested fixes
9. Confidence / assumptions
```

For index explanations, use:

```txt
1. Index summary
2. Columns/predicate/method
3. Queries likely helped
4. Write overhead
5. Extension or method requirements
6. Risks or limitations
7. Suggested improvements
8. Confidence / assumptions
```

### 7.5 AI safety boundaries

AI should not:

- execute SQL;
- bypass backend validation;
- silently mutate schema;
- invent authoritative state not present in SQL/metadata;
- replace confirmation flows;
- replace backend dependency checks;
- claim a policy is active unless PostgreSQL introspection confirms it.

AI may:

- explain generated SQL;
- summarize schema state;
- identify likely risks;
- suggest indexes or constraints;
- explain RLS behavior;
- recommend next steps;
- ask the user to verify assumptions.

---

## 8. Backend-enforced work already planned

Backend work is currently expected to enforce or support:

- warnings/health checks;
- staged/pending changes or migration-oriented workflows;
- dependency awareness for schema edits;
- confirmation tokens for destructive/security-decreasing operations;
- save-as-migration for visual operations;
- authoritative introspection of PostgreSQL state;
- generated SQL previews;
- structured AST validation;
- rejecting unsafe or invalid payloads.

Frontend should avoid duplicating backend authority. The UI can pre-validate for better UX, but the backend remains the source of truth for validation, SQL generation, and execution.

---

## 9. Future templating plan

Templating is a future plan and should not block the current visual schema/table work.

Template support should eventually help users create common table patterns quickly.

Potential templates:

- blank table;
- user-owned table;
- workspace-owned table;
- tenant-owned table;
- audit log table;
- join table;
- soft-delete table;
- vector documents table;
- events table;
- billing/customer table;
- team membership table.

Templates may prefill:

- columns;
- primary key;
- timestamps;
- owner/user foreign key;
- workspace/tenant foreign key;
- common indexes;
- RLS enabled/forced state;
- policies;
- comments;
- check constraints;
- migration label.

Template UX should remain optional:

```txt
Start from
├── Blank table
└── Template
```

The normal create-table flow should still be available after selecting a template.

---

## 10. Operation modes and safety model

Visual schema operations should support consistent modes where backend supports them:

```txt
Actions
├── Preview
├── Apply now
└── Save as migration
```

### 10.1 Preview

Preview means:

- validate the operation;
- generate SQL;
- do not execute DDL;
- do not create migration;
- show warnings/errors.

### 10.2 Apply now

Apply now means:

- validate the operation;
- generate SQL;
- require confirmation for destructive/security-decreasing operations;
- execute DDL;
- refresh schema state from PostgreSQL;
- broadcast schema change where supported.

### 10.3 Save as migration

Save as migration means:

- validate the operation;
- generate SQL;
- create migration record;
- do not execute DDL immediately;
- show migration metadata;
- make clear that database schema has not changed yet.

### 10.4 Destructive/security-sensitive operations

These should require strong warnings and confirmation where backend requires it:

- drop table;
- drop column;
- change column type where data loss is possible;
- drop constraint;
- drop index;
- disable RLS;
- no-force RLS;
- drop policy;
- remove restrictive policy behavior;
- operations that reduce access isolation.

---

## 11. Dependency awareness expectations

The UI should anticipate dependencies, and the backend should enforce them.

Examples:

- column used by policy;
- column used by index;
- column used by check constraint;
- column used by foreign key;
- column used by primary key;
- column used by unique constraint;
- policy uses a column being renamed or dropped;
- partial index predicate references changed column;
- RLS enabled with missing policies;
- generated SQL requires extension;
- concurrent index build not allowed in current operation mode;
- visual metadata exists but PostgreSQL policy no longer matches.

Frontend behavior:

- show dependencies before risky changes;
- prevent obviously invalid submissions;
- highlight affected schema segments;
- include dependency warnings in Review;
- still rely on backend for authoritative validation.

---

## 12. Non-goals for first implementation

Do not over-expand the first implementation with:

- full visual ERD canvas;
- full arbitrary PostgreSQL expression parser;
- every PostgreSQL index option;
- complete GRANT/REVOKE role management;
- bulk multi-table schema editing;
- automatic AI-generated security models without user review;
- raw SQL as the primary workflow;
- deleting/reworking current schema page before table workspace direction is proven.

---

## 13. Suggested implementation slices

### Slice 1: Table page shell

- Add top-level Data and Schema tabs to `tables/[tableName]`.
- Keep current table data UI inside Data.
- Add Schema shell.
- Leave current schema pages unchanged.

### Slice 2: Schema overview and read-only structure

- Add Schema Overview.
- Show columns, relationships, constraints, indexes, policy status, permissions summary, activity/migration summary, and settings entry points.
- Use existing backend introspection APIs.

### Slice 3: AI schema explanation

- Add AI explain action for full current schema.
- Add segment selector for explanation scope.
- Send SQL for selected scope/page as primary AI context.
- Render ordered response sections.

### Slice 4: Column and table settings editing

- Add/edit/drop columns.
- Rename table.
- Edit table/column comments.
- Add generated SQL preview.
- Support apply now and save as migration where backend supports it.

### Slice 5: Constraints and indexes editing

- Add/edit/drop constraints where supported.
- Add/drop indexes.
- Support partial/vector index UI where backend capabilities allow.
- Surface dependency warnings.

### Slice 6: RLS and policies

- Call policy capabilities first.
- Show RLS status.
- Add enable/disable/force/no-force controls.
- Add policy list.
- Add visual AST policy builder.
- Add confirmation flows.
- Add save-as-migration flows.

### Slice 7: Create Table visual builder

- Basics.
- Columns.
- Constraints.
- Indexes.
- Security.
- Review.
- AI explanation.
- SQL preview.
- Create now / save as migration.

### Slice 8: Future templates

- Add template entry point.
- Add template selection.
- Prefill create-table builder from selected template.
- Keep user-editable review before creation.

---

## 14. Final agreed current direction

Current direction:

```txt
Table page
├── Data
└── Schema
    ├── Overview
    ├── Columns
    ├── Relationships
    ├── Constraints
    ├── Indexes
    ├── Policies
    ├── Permissions
    ├── Activity / Migrations
    └── Settings
```

Create Table direction:

```txt
Create Table
├── Basics
├── Columns
├── Constraints
├── Indexes
├── Security
└── Review
```

AI direction:

```txt
AI Explain
├── Select scope
├── Send SQL for selected scope/page
├── Return ordered explanation
└── Keep backend authoritative
```

Future plan:

```txt
Templates
├── Optional start point
├── Prefill table design
└── Continue through normal visual builder
```

Do now:

- add Schema Overview to the plan;
- add AI explain current schema and selected segment to the plan;
- preserve future templating context;
- keep schema page unchanged for now;
- avoid anchoring the new design to current schema page implementation.
