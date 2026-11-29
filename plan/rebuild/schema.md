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
2. **Preview**: the same body with `dry_run: true`. The panel renders exactly what returns: `sql`, `risk_level` and `risk_reasons`, `affected_objects`, `warnings` (a union narrowed on `code`: `SCHEMA_CHANGE_CONFLICTS`, `RISK_LEVEL`, `CONFIRMATION_CHALLENGE`, `CONFIRMATION_REQUIRED`, `ACTIVE_ROW_EDITS`, `EXTENSIONS_REQUIRED`, `EXTENSION_DEPENDENCIES`, and the message codes such as `PARENT_NOT_APPLIED` and `ENUM_VALUE_DROP_REQUIRES_REPLACEMENT_WORKFLOW`), `conflicts`, `extensions_required` (with a link to enable), `next_actions`, and the projection notes. A preview never authorises an apply; its token, if any, is ignored.
3. **Choose how to apply**: `null` means `now`. The modes are `now` (register and apply), `pending` (register and leave), `review_required` (register and wait for review), `background` (register and a worker applies it; the default for concurrent index builds) and `queued` (register and set aside for a person to apply). `pending` and `queued` are the same on the server, so the console offers only `pending`, labelled "Save for later". Every mode registers a migration. No field lists the allowed modes, so the console offers them from the preview's `risk_level` and `next_actions` together with the governance policy's `review_required_risk_levels`: when the risk level is listed there, `now` and `background` are not offered and review is. Never `save_as_migration`.
4. **Submit**: `dry_run: false`, the chosen `apply_mode`, `base_schema_epoch`. One flight at a time, cancelled if the panel closes.
5. **Answer**:

| Answer                                                                          | What the flow does                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status: "applied"`                                                             | Close, toast, refetch the affected objects; the socket event confirms for everyone else                                                                                                                                                                                                                          |
| `migration_id` set, `status` `pending`, `queued`, `needs-review` or `applying`  | Toast with a link to the migration on the timeline; `applying` also follows the apply on the socket                                                                                                                                                                                                              |
| `requires_confirmation`, with the token in the `CONFIRMATION_CHALLENGE` warning | Confirmation step: the SQL and risk again, the confirmation text from the response, a typed confirmation for destructive and security-decreasing changes; resend the same body with `confirmed: true` and the token. The token lasts `expires_in_seconds` from when the answer arrived; past that, preview again |
| `STALE_SCHEMA` (409 or `code`)                                                  | Refetch the epoch and the object, show what changed, return to preview                                                                                                                                                                                                                                           |
| `status: "refresh-needed"`                                                      | Same as `STALE_SCHEMA`: refetch the epoch and the object, then preview again                                                                                                                                                                                                                                     |
| `READ_ONLY_CONNECTION` or `ACCESS_UNVERIFIED` (403)                             | Show `hint`, `current_role` and `missing_privileges`; offer only Save for later on this connection (`ACCESS_UNVERIFIED` is retryable after a refresh)                                                                                                                                                            |
| `MIGRATION_REGISTRATION_REQUIRED`                                               | Resubmit with an explicit `apply_mode`, `pending` by default, after telling the user it will be saved as a pending migration                                                                                                                                                                                     |
| `ENUM_VALUE_DROP_UNSUPPORTED`                                                   | Explain that enum values cannot be dropped; suggest a replacement migration                                                                                                                                                                                                                                      |
| `status: "blocked"` or `"failed"` with `error`                                  | Show `message` and `error`; keep the draft for editing                                                                                                                                                                                                                                                           |
| 422 field errors                                                                | On the fields named                                                                                                                                                                                                                                                                                              |

6. **Rules**: editing the draft after a preview discards the preview and any token. SQL is never rewritten silently. SQL the backend could not classify is shown as risky. The panel is disabled for viewers and share-link guests before any request, and while the connection's write access is unverified (the backend refuses even dry runs then). On a read-only connection, or one whose role cannot create objects in the schema (`can_ddl: false`), the preview runs and the change can be saved for later or for review, but Apply now and Background are not offered (`schema.apply`, migrations.md 2026-11-25).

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

Every editor change registers a migration, so `auto-migrate` only catches changes made outside the console between a snapshot and the diff. It is not part of the normal flow: the console takes no snapshot on entry and offers no "Generate migration" button. If drift adoption needs it later, it belongs with the drift banner on the migrations page.

## Roles

| Action                                                                                            | Minimum                                                                                                   |
| ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Read structure, diagram, access, compare results, export                                          | viewer, and share-link guests for reads                                                                   |
| Preview a structural change, save it for later or for review, compare, save a diff as a migration | editor, on a connection whose write access is verified (`capabilities.access.can_write` is not `unknown`) |
| Apply a structural change now or in the background                                                | editor, on a connection with `can_write: yes` and `can_ddl: true`                                         |
| Masked columns, display column                                                                    | admin                                                                                                     |

## Backend answers

| Question                                | Answer                                                                                                                                                                                   |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| What each `apply_mode` does             | As in step 3, now in the doc's Apply modes table. `pending` and `queued` behave the same. No allowed-modes field.                                                                        |
| After `MIGRATION_REGISTRATION_REQUIRED` | Resubmit with an explicit `apply_mode`, normally `pending`.                                                                                                                              |
| Auto-migrate                            | Only for changes made outside the editor; hidden from the normal flow.                                                                                                                   |
| Retries                                 | No idempotency key, but a retry with the same label and identical SQL returns the existing migration. Sending `base_schema_epoch` makes a stale retry fail instead of registering twice. |
