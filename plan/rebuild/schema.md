# Schema

The structure side of a connection: what is in each schema, one object's structure, types, sequences, access, comparison, and the one flow every structural change goes through. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/schema-editor.md` (permission guard, migration registration, risk levels, `SqlPreviewResponse`, request fields, error codes, every route), `schema-intelligence.md`, the `schema-and-migrations` skill. The data side (rows) is in [spreadsheet.md](./spreadsheet.md); a table's structure is shown here and in the spreadsheet's Structure panel, from the same query.

## Pages

All under `/w/[ws]/c/[connectionId]/schema`, with the schema dropdown (workspace default schema, else `public`) and the branch switcher in the section header.

| Page                         | What it is                                                                                                                                                                                                                                                                                                                                                                                                                    | Main reads                                                                                                              |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `/schema/[schema]`           | **List** view: tables, views, materialized views and partitioned tables, with kind, row estimate and comment; no per-table calls on load. **Diagram** view: tables and foreign keys laid out automatically (elkjs, drawn with @xyflow/svelte), pan and zoom, click to open. **Access** tab: the exposure matrix. A **live or projected** toggle shows the schema after pending migrations. Actions: New table, Export as SQL. | `GET /schema/{id}/tables`, `GET /schema/{id}` (diagram), `GET .../projected`, `GET .../access-matrix`, `GET .../export` |
| `/schema/[schema]/[table]`   | One object. Header: name, kind, comment, row estimate, "Browse data", menu (rename, comment, drop). Tabs below.                                                                                                                                                                                                                                                                                                               | `GET /schema/{id}/tables/{table}`                                                                                       |
| `/schema/[schema]/types`     | Enums: values in order; add value (with position), rename value; drop type.                                                                                                                                                                                                                                                                                                                                                   | `GET /schema/{id}/enums`                                                                                                |
| `/schema/[schema]/sequences` | Sequences: type, start, increment, bounds, cycle; create, alter, drop.                                                                                                                                                                                                                                                                                                                                                        | `GET .../sequences`, `GET .../sequences/{name}`                                                                         |
| `/schema/extensions`         | See [extensions.md](./extensions.md).                                                                                                                                                                                                                                                                                                                                                                                         |                                                                                                                         |
| `/schema/compare`            | Compare this database with another connection, with pasted SQL, or with a backup file (below).                                                                                                                                                                                                                                                                                                                                | diff routes                                                                                                             |

**Table tabs**

| Tab           | Shows                                                                                                     | Edits (schema-change flow)                                                                                                                                                                    |
| ------------- | --------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Columns       | Name, type (`data_type`), nullable, default, identity or generated (with its expression), comment, masked | Add, alter (several properties at once use the atomic `PUT .../columns/{column}`), drop, comment                                                                                              |
| Indexes       | Name, method, columns, unique, size and use where known                                                   | Create (method from `GET /schema/index-methods`, "build without locking writes" for `concurrently`), rename, drop (risk depends on use)                                                       |
| Constraints   | Primary key, unique, check (`sqltext`)                                                                    | Add primary key, unique, check (built from a visual expression, no raw SQL); drop                                                                                                             |
| Relationships | Outgoing foreign keys, and incoming ones from `referencing-foreign-keys`                                  | Add foreign key (pick table and columns), change on-delete and on-update (always destructive: drop and re-add), rename, drop                                                                  |
| Security      | RLS on or off and forced, policies (visual or SQL), grants, masked columns                                | Enable, force (security sensitive); disable, stop forcing, drop policy (security decreasing, always confirmed); create and alter policies; grant and revoke; masked columns (owner and admin) |
| Definition    | DDL (`tables/{table}/export`), live against projected (`tables/{table}/projected`)                        | Read-only                                                                                                                                                                                     |

Views and materialized views show Columns and Definition only.

## Reading and freshness

- Reads are never polled. A `schema_changed` socket event (`change_kind`, `object_name`, `table_name`) refetches the affected list or table, debounced by at least 250 ms. `table_schema_epoch_changed` and `policy_metadata_refresh_required` refetch the table or its policies. A `migration_applied` event invalidates by its epochs.
- **Epochs**: every structural request sends `base_schema_epoch`, taken from the last read (`schema_epochs` on table detail, or `GET .../schema-epochs`). The flow never sends an epoch older than what the page shows.
- **Pending changes**: `pending_schema_changes` and `projection_banner` from the list and table reads show a banner: how many pending migrations touch this schema or table, whether any is destructive, and whether the projection is complete. The banner links to the migrations timeline filtered to this table.
- **Unknowns**: `unreadable_entities`, `grants_known: false` and `rls_known: false` render as "Unknown", never as empty or off.
- **Option lists** (`index-methods`, `policy-capabilities`) load once per session. The column type catalogue is the static constant in code.

## The schema-change flow

One state machine, used by every route that returns `SqlPreviewResponse` or `SchemaChangeApplyResponse`: every schema edit here, the Structure panel, the column header menu, extensions, import schema steps, AI schema suggestions, monitoring recommendations and restore's recreate tables. It lives in `src/lib/features/schema-change`, with a test beside it.

```
draft -> previewing -> previewed -> submitting -> applied | pending | needs_confirmation | blocked | failed
                ^          |                            |
                |          '-- draft edited: discard ---'
                '--------- stale (STALE_SCHEMA): refetch epoch, re-preview
```

1. **Draft**: the form holds what the user wants. It never computes SQL, risk or conflicts.
2. **Preview**: the same body with `dry_run: true`. The panel renders exactly what returns: `sql`, `risk_level` and `risk_reasons`, `affected_objects`, `warnings`, `conflicts`, `extensions_required` (with a link to enable), `next_actions`, and the projection notes. A preview never authorises an apply; its token, if any, is ignored.
3. **Choose how to apply**: the `apply_mode` options the backend allows for this change (open question 1): apply now, save as a pending migration, send for review, or run in the background for long index builds. Never `save_as_migration`.
4. **Submit**: `dry_run: false`, the chosen `apply_mode`, `base_schema_epoch`. One flight at a time, cancelled if the panel closes.
5. **Answer**:

| Answer                                         | What the flow does                                                                                                                                                                                                                                                        |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status: "applied"`                            | Close, toast, refetch the affected objects; the socket event confirms for everyone else                                                                                                                                                                                   |
| `migration_id` set (pending or review)         | Toast with a link to the migration on the timeline                                                                                                                                                                                                                        |
| `requires_confirmation` with `confirm_token`   | Confirmation step: the SQL and risk again, the confirmation text from the response, a typed confirmation for destructive and security-decreasing changes; resend the same body with `confirmed: true` and the token. The token lasts 15 minutes; past that, preview again |
| `STALE_SCHEMA` (409 or `code`)                 | Refetch the epoch and the object, show what changed, return to preview                                                                                                                                                                                                    |
| `READ_ONLY_CONNECTION` (403)                   | Show `hint`, `current_role` and `missing_privileges`; disable further edits on this connection                                                                                                                                                                            |
| `MIGRATION_REGISTRATION_REQUIRED`              | The change cannot run directly here; offer to save it as a pending migration (open question 2)                                                                                                                                                                            |
| `ENUM_VALUE_DROP_UNSUPPORTED`                  | Explain that enum values cannot be dropped; suggest a replacement migration                                                                                                                                                                                               |
| `status: "blocked"` or `"failed"` with `error` | Show `message` and `error`; keep the draft for editing                                                                                                                                                                                                                    |
| 422 field errors                               | On the fields named                                                                                                                                                                                                                                                       |

6. **Rules**: editing the draft after a preview discards the preview and any token. SQL is never rewritten silently. SQL the backend could not classify is shown as risky. The panel is disabled for viewers, share-link guests and read-only connections, before any request (the backend refuses even dry runs from them).

## Editors

- **New table**: name, columns (type picker from the catalogue with smart defaults such as UUID v4 or v7, vector dimensions with presets), primary key, foreign keys, indexes, unique and check constraints, and optional RLS policies, all in one bundled request. Plan quota is checked before opening.
- **Policy editor**: driven entirely by `policy-capabilities`: commands, permissive or restrictive, roles, and USING and WITH CHECK expressions built from the allowed operators and operand kinds (column, literal, `auth_uid`, JWT claim, current user or role), within the depth and length limits. Policies with `editable_visual: false` show their SQL read-only.
- **Check constraint**: the same visual expression builder; no raw SQL.
- **Drop table**: the confirm step lists incoming foreign keys from `referencing-foreign-keys`, since they block or cascade.
- **Enum value drop**: the control is shown disabled with the reason; the backend always refuses it.

## Access tab

From `access-matrix`: a summary count (critical, warning, ok, unknown) and one row per table with RLS on and forced, policy count, grants, and the exposure verdict. Unknown cells say "Unknown". A row opens the table's Security tab.

## Compare

| Against            | Route                                                                                     | How it runs                                                                                                                                           |
| ------------------ | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Another connection | `POST /schema/{id}/diff` (structured changes and SQL), or `POST /schema/diff` (async job) | The async job returns `job_id`; checked every 2 to 3 seconds until `COMPLETED`, `FAILED` or `TIMEOUT`, bounded. 5 per minute: a 429 pauses the button |
| Pasted SQL         | `POST .../diff-against-sql`                                                               | Async job, same checks                                                                                                                                |
| A backup file      | `POST .../diff-against-calyph` (multipart `.calyph.gz`)                                   | Async job, same checks                                                                                                                                |

The result is a change list grouped by object, destructive changes badged, the SQL in a read-only editor, and "Save as migration" (`diff-migration`), which lands on the timeline and warns when it conflicts. Comparing two points in this connection's history lives on the migrations timeline (`history-diff`).

## Snapshot and generated migrations

- On entering the Schema section, the console takes a snapshot (`POST .../snapshot`, kept 2 hours) and holds its id for the session.
- "Generate migration from my changes" (`auto-migrate`) creates a migration from everything changed since the snapshot. Hidden when `redis_available` is false. "No changes detected" when nothing changed.
- How this relates to changes already saved as pending migrations is open question 3.

## Roles

| Action                                                                     | Minimum                                       |
| -------------------------------------------------------------------------- | --------------------------------------------- |
| Read structure, diagram, access, compare results, export                   | viewer, and share-link guests for reads       |
| Preview or make any structural change, compare, save a diff as a migration | editor, on a connection that is not read-only |
| Masked columns, display column                                             | admin                                         |

## Open backend questions

1. **What each `apply_mode` does.** The request field lists `now`, `pending`, `review_required`, `background` and `null`, but no doc says what each does, which is the default for `null`, or how the console learns which modes are allowed for a given change (for example when governance requires review for risky changes, or when only `background` suits a concurrent index). Is there a field on the preview, or should the console read `review_required_risk_levels` from the governance policy?
2. **`MIGRATION_REGISTRATION_REQUIRED`.** When this comes back, is resubmitting with `apply_mode: "pending"` the right next step, or does `next_actions` say so?
3. **Snapshot and auto-migrate.** If schema changes already create pending migrations through `apply_mode`, what does `auto-migrate` add: is it only for changes applied with `now`, which otherwise leave no migration? Should the console offer it at all when every change goes through the registry?
4. **Idempotency for schema changes.** Schema-change bodies take no idempotency key. If a submit times out and the user retries, can the same change be registered twice, and how should the console guard against that?
