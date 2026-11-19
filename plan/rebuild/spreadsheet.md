# Spreadsheet and table structure

How a table's data is browsed and edited (`/tables/[schema]/[table]`), and how its structure is reached from there. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/tables.md` (Value encoding, Lock keys, the row, lock, undo and display-column routes), `src/docs/api/schema-editor.md` (`GET /{connection_id}/tables/{table_name}` and its Column object, `GET /{connection_id}/enums`), and the static column-type catalogue.

## Where a table's structure lives

The structure views (Columns, Indexes, Constraints, Relationships, Security, Definition) are built once and shown in two places:

- **Schema table page** `/schema/[schema]/[table]`: the full page, one tab per view. A "Browse data" link goes to the spreadsheet.
- **Structure panel** on the spreadsheet: a slide-in panel that pushes the grid aside, with the same tabs and an "Open in Schema" link. The grid keeps its filters, selection and unsaved edits while it is open.
- **Column header menu** on the spreadsheet: rename, change type, add index on this column, mask, use as display column. Structural actions open the shared schema-change panel.

Both places read `GET /schema/{id}/tables/{table}` through one query, so they never disagree. Masked (sensitive) columns are set in the Security tab; the display column is set from the Columns tab. Both are owner and admin only, and both change what the grid shows.

## Which row routes to call

Every single-row action has a path form (`/rows/{pk_value}`) and a body form (`pk` object in the body). `GET .../pk` returns `pk_columns`.

| Table key                                      | Update, delete, undo                                                               | Lock claim                                 | Lock renew and release                                                                            |
| ---------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| One column, value has no `/` and is not `lock` | Path routes, `pk_value` URL-encoded with `encodeURIComponent`                      | `POST .../rows/{pk_value}/lock?pk_column=` | Path routes with the `pk_value` the claim returned and the same `pk_column`; stays in Redis       |
| One column, value contains `/` or is `lock`    | Body routes: `PATCH .../rows`, `POST .../rows/delete`, `POST .../rows/undo`        | `POST .../rows/lock`                       | `PUT` and `DELETE .../rows/lock` with the canonical `pk_value` the claim returned; stays in Redis |
| Several columns (composite)                    | Body routes                                                                        | `POST .../rows/lock`                       | `PUT` and `DELETE .../rows/lock` with the canonical `pk_value` the claim returned; stays in Redis |
| No primary key (`pk_columns` empty)            | None: rows are read-only                                                           | None                                       | None                                                                                              |
| A key column is masked                         | None: every keyed call returns 422 `SENSITIVE_COLUMN_QUERY`, so rows are read-only | None                                       | None                                                                                              |

Bulk update and bulk delete take a single `pk_column`, so they are offered only on one-column keys. The backend has offered to design a composite form (`pks: [{col: value}]`); see open question 1.

## Editing

| Where                                 | Used for                                                                                                                                      |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Inline in a cell                      | Short text, numbers, booleans, enums. Enter saves, Esc cancels.                                                                               |
| Row panel (slide-in, pushes the grid) | New row, whole-row edit, and any cell whose editor needs room: dates, foreign keys, JSON, arrays, `bytea`. "Save" and "Save and add another". |

- Editing an existing row claims its lock, renews it about every 15 seconds and releases it on save or cancel. The lock expires 30 seconds after renewals stop. A new row needs no lock.
- Insert sends `data` with `base_schema_epoch`. Update sends only the changed columns in `data`, plus `row_version` with the values last read (masked columns left out) and the epochs.
- Values are sent back in the form they were read (see Value encoding in `tables.md`). Field editors convert user input into that form.
- Inline cells and the row panel use the same field editors, so validation is the same everywhere.

## Field editors

Chosen from each column's metadata in `GET /schema/{id}/tables/{table}`: `data_type` (`format_type()` output, with modifiers), `nullable`, `default`, `is_primary_key`, `identity`, `generated`, `generation_expression`, `is_updatable`, `character_maximum_length`, `numeric_precision`, `numeric_scale`, `datetime_precision`, `is_array`, `element_type`; plus the table's `foreign_keys`, the connection's display columns, and the enums list.

| Column                                                                                                                                                     | Editor                                                                 | Read as                            | Sent as                                                | Client check                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foreign key (any type)                                                                                                                                     | Searchable dropdown over the referenced table (see Foreign keys below) | Key value                          | Key value as read                                      | Only values from the list. A multi-column key is one choice that fills every column of the key.                                                                                             |
| Enum (`type_kind: "enum"`; matched to the enums list by `base_type`, or by `data_type` split on the dot with quotes stripped, against `schema` and `name`) | Select of its values                                                   | String                             | String                                                 | Only listed values                                                                                                                                                                          |
| `boolean`                                                                                                                                                  | Switch; three-way (true, false, null) when nullable                    | `true` / `false`                   | JSON boolean                                           |                                                                                                                                                                                             |
| `smallint`, `integer`                                                                                                                                      | Number input                                                           | JSON number                        | JSON integer                                           | Whole number; -32768 to 32767, or -2147483648 to 2147483647                                                                                                                                 |
| `bigint`                                                                                                                                                   | Number input, value kept as a string                                   | String                             | String of digits                                       | Whole number within the 64-bit range, checked on the string, never through a JS number                                                                                                      |
| `numeric(p,s)`                                                                                                                                             | Decimal input, value kept as a string                                  | String with the stored scale       | Decimal string                                         | At most `numeric_precision` digits and `numeric_scale` decimals; no exponent form                                                                                                           |
| `real`, `double precision`                                                                                                                                 | Number input                                                           | JSON number                        | JSON number                                            |                                                                                                                                                                                             |
| `text`, `varchar(n)`, `char(n)`                                                                                                                            | Text input; text area for long text                                    | String                             | String                                                 | Length up to `character_maximum_length`                                                                                                                                                     |
| `uuid`                                                                                                                                                     | Text input, with "Generate" when the column has no default             | String                             | String                                                 | UUID format                                                                                                                                                                                 |
| `date`                                                                                                                                                     | Calendar                                                               | `"2026-03-04"`                     | ISO 8601 date                                          |                                                                                                                                                                                             |
| `timestamp(p)`                                                                                                                                             | Calendar and time                                                      | ISO 8601, no offset                | ISO 8601, no offset                                    | Fraction digits up to `datetime_precision`                                                                                                                                                  |
| `timestamptz(p)`                                                                                                                                           | Calendar, time and a visible time zone; shown in the viewer's zone     | ISO 8601 in UTC                    | ISO 8601 with the offset                               | Fraction digits up to `datetime_precision`                                                                                                                                                  |
| `time`, `timetz`                                                                                                                                           | Time picker                                                            | `"05:06:07"`, `timetz` with offset | ISO 8601 time                                          | Fraction digits up to `datetime_precision`                                                                                                                                                  |
| `interval`                                                                                                                                                 | Amounts for years, months, days, hours, minutes, seconds               | ISO 8601 duration (`P1M2DT3H`)     | ISO 8601 duration                                      | Months kept separate from days                                                                                                                                                              |
| `json`, `jsonb`                                                                                                                                            | Code editor (CodeMirror)                                               | The JSON value                     | The editor's text as a string, which the server parses | Must parse                                                                                                                                                                                  |
| Arrays (`is_array`)                                                                                                                                        | List of the `element_type` editor; nested for multi-dimensional        | JSON array                         | JSON array                                             | Each item checked as the element type, with `element_character_maximum_length`, `element_numeric_precision`, `element_numeric_scale` and `element_datetime_precision`; `null` items allowed |
| `vector(n)`, `halfvec(n)`                                                                                                                                  | List of numbers                                                        | Text form `"[1,2,3]"`              | JSON array of finite numbers                           | Exactly `n` numbers                                                                                                                                                                         |
| `sparsevec`                                                                                                                                                | Text input                                                             | Text form `\"{1:1.5}/5\"`          | Text form                                              | The server decides                                                                                                                                                                          |
| `bytea`                                                                                                                                                    | Preview with size, download, replace from a file                       | Base64                             | Base64                                                 | The whole request must stay under 1 MiB; base64 adds a third, so a file is capped at about 750 KiB, checked before sending                                                                  |
| `inet`, `cidr`, `macaddr`                                                                                                                                  | Text input                                                             | String                             | String                                                 | Format check                                                                                                                                                                                |
| Domain (`type_kind: "domain"`)                                                                                                                             | The editor of its `base_type` (resolved through chains of domains)     | Base type's form                   | Base type's form                                       | Base type's checks plus `character_maximum_length` and precision; the domain's own check is enforced by the server (`CHECK_VIOLATION` with `domain`)                                        |
| Anything else                                                                                                                                              | Plain text, labelled as unchecked                                      | PostgreSQL text form               | String                                                 | The server decides                                                                                                                                                                          |

## Rules for every editor

- **Untouched, NULL and DEFAULT are different.**
  - A column left out of `data` gets its default on insert and is not touched on update.
  - NULL is an explicit choice, offered only on nullable columns, and sends `null`.
  - "Reset to default" sends `{"$default": true}` and is offered on update for columns that have a default.
  - An empty string is a value.
- **Columns the database computes** (`is_updatable: false`: identity `always`, generated (any non-null `generated`; the answer lists `stored`, the doc also `virtual` on PostgreSQL 18), and columns of materialized views and views Postgres cannot write through) are hidden on a new row and read-only on an existing one. A generated column shows its `generation_expression`. Identity `by_default` columns are editable but left out unless the user types a value.
- **Primary key** is editable on a new row and locked on an existing one.
- **Masked columns** are write-only. The cell shows `••••••`. On a new row the field is a normal input. On an existing row it is empty with "Type to replace"; left empty, it is left out of `data` and the stored value is kept. The placeholder is never sent (the server would reject it with 422 `MASKED_VALUE_WRITE`). Masked columns get no filter or sort controls.
- **Check constraints** come as `{name, sqltext}`, where `sqltext` is the full `pg_get_constraintdef` output (`CHECK ((num >= (0)::numeric))`). The row panel lists them under "Rules". The browser does not parse SQL; the server decides, and a violation names the columns involved (below).
- **Server errors land on the field.** All use the standard envelope and never echo row values or database detail.
  - 400 `INVALID_VALUE`: on `column`, with `expected` as the help text.
  - 422 `CHECK_VIOLATION`, `NOT_NULL_VIOLATION`, `VALUE_TOO_LONG`, `VALUE_OUT_OF_RANGE`, `INVALID_INPUT_SYNTAX` and 409 `UNIQUE_VIOLATION`, `EXCLUSION_VIOLATION`: on each column in `columns`, naming `constraint`. When `columns` is `null` (a domain check) or empty, the message goes on the matching rule in the Rules list, or at the top of the panel. Bulk update adds `pk` to say which row failed.
  - 409 foreign key errors: on the named `column`, or the `constraint` when no column is given.
  - 422 `COLUMN_NOT_WRITABLE`: on `column`. The metadata should prevent it, so treat it as stale structure and refetch.
  - 400 `UNKNOWN_COLUMN`: the structure changed; refetch it.
  - 409 `StaleRowError`: `conflicts: [{column, expected, actual}]` shows your value and the live value side by side per column, and you choose.
  - 413: the request is over the 1 MiB body limit. Its body is `{"detail": "Payload Too Large. ..."}`, not the standard envelope, so it is matched on status. Sizes are checked before sending, so this is a fallback.

## Foreign keys

- `GET /tables/{id}/display-columns` is loaded once per connection. It maps `"schema.table"` to the column a dropdown shows.
- The dropdown searches the referenced table with `rows/query`: `ilike` on the display column, or on the key when none is set (`ilike` casts any type to text), 20 rows, sorted by the display column. Typing is debounced by at least 300 ms; `rows/query` allows 300 requests a minute per user.
- With a display column, an option reads "label (key)". Without one, it shows the key alone, and owners and admins see "Set a display column" linking to the referenced table's Columns tab. The console does not guess a label.
- Setting a display column: `PUT /tables/{id}/display-columns` from the column menu, owner and admin only. A masked column cannot be chosen (422 `DISPLAY_COLUMN_SENSITIVE`). Masking the display column clears it; the response's `display_column_cleared` is shown as a notice.

## Grid states

The grid holds fetched rows in TanStack Query and unsaved edits in a separate layer keyed by the row's lock key (below). A refetch, including one triggered by another user's change over the socket, never overwrites a cell being edited.

**Row identity.** Locks from `GET .../locks`, the socket and 409 `RowLockConflict` name rows by one canonical string (Lock keys in `tables.md`): integer, text and uuid as text (uuid lowercase); numeric without trailing zeros; `timestamptz` in UTC as `+00:00`; `timestamp`, `date`, `time` in ISO 8601; a composite key as a JSON array of those parts. The grid computes the same string for each row to match locks and to key the edit layer.

**Table**

| State                                    | Source                                                                       | What the user sees                                             |
| ---------------------------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------- |
| Loading, empty, empty because of filters | `rows/query`                                                                 | Skeleton; empty state; "No rows match" with clear filters      |
| No primary key                           | `GET .../pk` returns empty `pk_columns`                                      | Rows readable; edit, delete and lock disabled, with the reason |
| A key column is masked                   | sensitive columns include a key column                                       | Rows readable; editing disabled, with the reason               |
| Cannot write                             | `READ_ONLY_CONNECTION`, or role viewer or share-link guest                   | Grid read-only, with the reason                                |
| Pending schema changes                   | `pending_schema_changes` from `GET .../pk`                                   | Banner for this table                                          |
| Structure changed underneath             | 409 `STALE_SCHEMA`, 400 `UNKNOWN_COLUMN`, or a `schema_changed` socket event | Writes blocked until refresh; structure and rows refetched     |
| Connection asleep or unreachable         | connection `status`, or 503 from a lock call                                 | Banner with "Wake up" (`POST /connections/{id}/ping`)          |

**Row**

| State                        | Source                                                                                  | What the user sees                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Clean                        |                                                                                         |                                                                                        |
| Being edited by me           | lock claimed                                                                            | Row marked; heartbeat running                                                          |
| Lock lost                    | renew returns `renewed: false`                                                          | Notice that the lock lapsed; the edit stays, and `row_version` still protects the save |
| Being edited by someone else | `GET .../locks`, `row_lock_claimed` / `row_lock_released` events, 409 `RowLockConflict` | Who (`holder.user_email`) and since when; editing disabled                             |
| Unsaved edits                | edit layer                                                                              | Changed cells marked; save and discard                                                 |
| Saving                       | request in flight                                                                       | Row busy; second submit blocked                                                        |
| Saved                        | 200                                                                                     | Toast with undo                                                                        |
| Undone                       | undo 200                                                                                | Row replaced by `restored_row`; any `skipped_columns` named as not restored            |
| Conflict                     | 409 `StaleRowError`                                                                     | Per-column mine against live; choose                                                   |
| Rejected                     | 400 `INVALID_VALUE`, 422 or 409 constraint violation, 409 foreign key error             | Error on the field                                                                     |
| Deleting                     | delete with `confirmed=false`, then `true` and the `confirm_token`                      | Preview, then confirm. A token is single use, so a failed confirm needs a new preview  |

**Cell**: masked, computed (not writable), invalid input, unsaved edit.

**Bulk and export**

| State                                                      | Source                                                                                           |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Selection, preview with per-row conflicts, running, result | `rows/bulk-update`, `rows/bulk-delete` with `confirmed=false`, then `true`; one-column keys only |
| Output cut off at the plan's limit                         | `X-Export-Truncated-At` header on export                                                         |
| Loading all rows, with progress and cancel                 | `GET .../stream` (SSE)                                                                           |

## Answered backend questions

Answered by the backend (`tables.md`, `schema-editor.md`, and the backend engineer's notes on PR #44):

| Question                        | Answer                                                                                                                                                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format of `data_type`           | `format_type()` with modifiers; enums and domains by name, schema-qualified outside the search path and quoted when needed. Length, precision, scale, fraction digits, `is_array` and `element_type` are separate fields. |
| Identity and generated columns  | `identity`, `generated`, `generation_expression` and `is_updatable` on each column. Writing one returns 422 `COLUMN_NOT_WRITABLE`.                                                                                        |
| Wire format of values           | One form per type, the same for reads and writes. `bigint` and `numeric` are strings; `timestamptz` is UTC ISO 8601; `interval` is an ISO 8601 duration; `bytea` is base64.                                               |
| Missing key, null and DEFAULT   | Left out means default on insert and untouched on update; `null` is SQL NULL; `{"$default": true}` writes DEFAULT.                                                                                                        |
| Masked columns on write         | Left out means untouched; `row_version` ignores them; sending `••••••` returns 422 `MASKED_VALUE_WRITE`. They cannot be filtered, sorted or used as keys.                                                                 |
| Composite and awkward keys      | `pk_columns` lists every key column; body-key routes exist for update, delete, undo and locks; path keys are URL-encoded; keys containing `/` or equal to `lock` need the body routes.                                    |
| Display column for foreign keys | `display_column` per table, set with `PUT /tables/{id}/display-columns`; `ilike` works on any type; `rows/query` allows 300 a minute.                                                                                     |
| Check constraint shape          | `{name, sqltext}` with the full `pg_get_constraintdef` text; no column list.                                                                                                                                              |
| Check constraint violations     | 422 `CHECK_VIOLATION` with `table`, `constraint`, `columns` (and `domain`, and `pk` on bulk update); the same envelope for the other constraint codes.                                                                    |
| Base type of a domain           | `type_kind` and `base_type` on each column; `null` when the catalog read fails.                                                                                                                                           |
| Size limits                     | 1 MiB per request body (413, non-standard body); no per-value limits; bulk update 500 rows, bulk delete 1000 keys, import chunk 5000 rows.                                                                                |
| Composite-key lock renewal      | `PUT` and `DELETE .../rows/lock` accept the claim's canonical `pk_value` and stay in Redis; release now returns 503 when it must reach an unreachable database.                                                           |
| Enum matching                   | The enums route returns unquoted `name` and `schema`; `type_kind: "enum"` marks enum columns.                                                                                                                             |
| Array element modifiers         | `element_type` keeps modifiers, and `element_*` fields carry the element's length, precision, scale and fraction digits.                                                                                                  |

## Open items

1. **Bulk actions on composite keys (decision for us).** The backend has no composite form for `rows/bulk-update` and `rows/bulk-delete`, and offered to design one using `pks: [{col: value, ...}]`, mirroring the body `pk`. Until then, bulk actions are hidden on composite-key tables. Recommendation: ask for it, since composite keys are common in join tables.
2. **`openapi.json` sync.** The answers say `type_kind`, `base_type`, the `element_*` fields and the constraint error shapes are declared in OpenAPI, but the `openapi.json` in this repo does not have them yet. Export it from the backend and regenerate the client before building the field editors.
3. **Docs gaps reported by the backend.** `tables.md` does not yet state the 1 MiB body limit, the 413 body shape, or the bulk and chunk row caps.
4. **Import chunk size.** Import chunks are capped at 5000 rows and 1 MiB; the import wizard sizes each chunk by encoded bytes, not by row count.
