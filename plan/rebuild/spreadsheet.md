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

| Table key                                      | Update, delete, undo                                                               | Lock claim                                 | Lock renew and release                                                                                |
| ---------------------------------------------- | ---------------------------------------------------------------------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| One column, value has no `/` and is not `lock` | Path routes, `pk_value` URL-encoded with `encodeURIComponent`                      | `POST .../rows/{pk_value}/lock?pk_column=` | Path routes with the `pk_value` the claim returned and the same `pk_column`, so Redis is hit directly |
| One column, value contains `/` or is `lock`    | Body routes: `PATCH .../rows`, `POST .../rows/delete`, `POST .../rows/undo`        | `POST .../rows/lock`                       | Body routes                                                                                           |
| Several columns (composite)                    | Body routes                                                                        | `POST .../rows/lock`                       | Body routes                                                                                           |
| No primary key (`pk_columns` empty)            | None: rows are read-only                                                           | None                                       | None                                                                                                  |
| A key column is masked                         | None: every keyed call returns 422 `SENSITIVE_COLUMN_QUERY`, so rows are read-only | None                                       | None                                                                                                  |

Bulk update and bulk delete take a single `pk_column`, so they are offered only on one-column keys (see open question 3).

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

| Column                                                                            | Editor                                                                 | Read as                            | Sent as                                                | Client check                                                                                                                                                                      |
| --------------------------------------------------------------------------------- | ---------------------------------------------------------------------- | ---------------------------------- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Foreign key (any type)                                                            | Searchable dropdown over the referenced table (see Foreign keys below) | Key value                          | Key value as read                                      | Only values from the list. A multi-column key is one choice that fills every column of the key.                                                                                   |
| Enum (`data_type` matches an enum, schema-qualified when outside the search path) | Select of its values                                                   | String                             | String                                                 | Only listed values                                                                                                                                                                |
| `boolean`                                                                         | Switch; three-way (true, false, null) when nullable                    | `true` / `false`                   | JSON boolean                                           |                                                                                                                                                                                   |
| `smallint`, `integer`                                                             | Number input                                                           | JSON number                        | JSON integer                                           | Whole number; -32768 to 32767, or -2147483648 to 2147483647                                                                                                                       |
| `bigint`                                                                          | Number input, value kept as a string                                   | String                             | String of digits                                       | Whole number within the 64-bit range, checked on the string, never through a JS number                                                                                            |
| `numeric(p,s)`                                                                    | Decimal input, value kept as a string                                  | String with the stored scale       | Decimal string                                         | At most `numeric_precision` digits and `numeric_scale` decimals; no exponent form                                                                                                 |
| `real`, `double precision`                                                        | Number input                                                           | JSON number                        | JSON number                                            |                                                                                                                                                                                   |
| `text`, `varchar(n)`, `char(n)`                                                   | Text input; text area for long text                                    | String                             | String                                                 | Length up to `character_maximum_length`                                                                                                                                           |
| `uuid`                                                                            | Text input, with "Generate" when the column has no default             | String                             | String                                                 | UUID format                                                                                                                                                                       |
| `date`                                                                            | Calendar                                                               | `"2026-03-04"`                     | ISO 8601 date                                          |                                                                                                                                                                                   |
| `timestamp(p)`                                                                    | Calendar and time                                                      | ISO 8601, no offset                | ISO 8601, no offset                                    | Fraction digits up to `datetime_precision`                                                                                                                                        |
| `timestamptz(p)`                                                                  | Calendar, time and a visible time zone; shown in the viewer's zone     | ISO 8601 in UTC                    | ISO 8601 with the offset                               | Fraction digits up to `datetime_precision`                                                                                                                                        |
| `time`, `timetz`                                                                  | Time picker                                                            | `"05:06:07"`, `timetz` with offset | ISO 8601 time                                          | Fraction digits up to `datetime_precision`                                                                                                                                        |
| `interval`                                                                        | Amounts for years, months, days, hours, minutes, seconds               | ISO 8601 duration (`P1M2DT3H`)     | ISO 8601 duration                                      | Months kept separate from days                                                                                                                                                    |
| `json`, `jsonb`                                                                   | Code editor (CodeMirror)                                               | The JSON value                     | The editor's text as a string, which the server parses | Must parse                                                                                                                                                                        |
| Arrays (`is_array`)                                                               | List of the `element_type` editor; nested for multi-dimensional        | JSON array                         | JSON array                                             | Each item checked by the element type's family; length and precision fields are `null` for arrays, so those limits are left to the server (open question 7); `null` items allowed |
| `vector(n)`, `halfvec(n)`                                                         | List of numbers                                                        | Text form `"[1,2,3]"`              | JSON array of finite numbers                           | Exactly `n` numbers                                                                                                                                                               |
| `sparsevec`                                                                       | Text input                                                             | Text form `\"{1:1.5}/5\"`          | Text form                                              | The server decides                                                                                                                                                                |
| `bytea`                                                                           | Preview with size, download, replace from a file                       | Base64                             | Base64                                                 | Size limit (open question 4)                                                                                                                                                      |
| `inet`, `cidr`, `macaddr`                                                         | Text input                                                             | String                             | String                                                 | Format check                                                                                                                                                                      |
| Domain                                                                            | The editor of its base type (open question 2)                          | Base type's form                   | Base type's form                                       | `character_maximum_length` and precision apply                                                                                                                                    |
| Anything else                                                                     | Plain text, labelled as unchecked                                      | PostgreSQL text form               | String                                                 | The server decides                                                                                                                                                                |

## Rules for every editor

- **Untouched, NULL and DEFAULT are different.**
  - A column left out of `data` gets its default on insert and is not touched on update.
  - NULL is an explicit choice, offered only on nullable columns, and sends `null`.
  - "Reset to default" sends `{"$default": true}` and is offered on update for columns that have a default.
  - An empty string is a value.
- **Columns the database computes** (`is_updatable: false`: identity `always`, generated (any non-null `generated`; the answer lists `stored`, the doc also `virtual` on PostgreSQL 18), and columns of materialized views and views Postgres cannot write through) are hidden on a new row and read-only on an existing one. A generated column shows its `generation_expression`. Identity `by_default` columns are editable but left out unless the user types a value.
- **Primary key** is editable on a new row and locked on an existing one.
- **Masked columns** are write-only. The cell shows `••••••`. On a new row the field is a normal input. On an existing row it is empty with "Type to replace"; left empty, it is left out of `data` and the stored value is kept. The placeholder is never sent (the server would reject it with 422 `MASKED_VALUE_WRITE`). Masked columns get no filter or sort controls.
- **Check constraints** come as `{name, sqltext}`, where `sqltext` is the full `pg_get_constraintdef` output (`CHECK ((num >= (0)::numeric))`). They do not say which columns they cover, and the browser does not parse SQL, so the row panel lists the table's checks under "Rules" rather than on a field. The server decides (open question 1).
- **Server errors land on the field.**
  - 400 `INVALID_VALUE`: on `column`, with `expected` as the help text.
  - 422 `COLUMN_NOT_WRITABLE`: on `column`. The metadata should prevent it, so treat it as stale structure and refetch.
  - 400 `UNKNOWN_COLUMN`: the structure changed; refetch it.
  - 409 duplicate or foreign key error: on the named `column` or `constraint`.
  - 409 `StaleRowError`: `conflicts: [{column, expected, actual}]` shows your value and the live value side by side per column, and you choose.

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
| Rejected                     | 400 `INVALID_VALUE`, 409 duplicate or foreign key error                                 | Error on the field                                                                     |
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

| Question                        | Answer                                                                                                                                                                                             |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Format of `data_type`           | `format_type()` with modifiers; enums and domains by name, schema-qualified outside the search path. Length, precision, scale, fraction digits, `is_array` and `element_type` are separate fields. |
| Identity and generated columns  | `identity`, `generated`, `generation_expression` and `is_updatable` on each column. Writing one returns 422 `COLUMN_NOT_WRITABLE`.                                                                 |
| Wire format of values           | One form per type, the same for reads and writes. `bigint` and `numeric` are strings; `timestamptz` is UTC ISO 8601; `interval` is an ISO 8601 duration; `bytea` is base64.                        |
| Missing key, null and DEFAULT   | Left out means default on insert and untouched on update; `null` is SQL NULL; `{"$default": true}` writes DEFAULT.                                                                                 |
| Masked columns on write         | Left out means untouched; `row_version` ignores them; sending `••••••` returns 422 `MASKED_VALUE_WRITE`. They cannot be filtered, sorted or used as keys.                                          |
| Composite and awkward keys      | `pk_columns` lists every key column; body-key routes exist for update, delete, undo and locks; path keys are URL-encoded, and keys containing `/` need the body routes.                            |
| Display column for foreign keys | `display_column` per table, set with `PUT /tables/{id}/display-columns`; `ilike` works on any type; `rows/query` allows 300 a minute.                                                              |
| Check constraint shape          | `{name, sqltext}` with the full `pg_get_constraintdef` text; no column list.                                                                                                                       |

## Open backend questions

1. **Check constraint violations.** When an insert or update breaks a check constraint, what comes back: status, `code`, and does the body name the constraint (and a column, when there is one)? The concurrency error table lists duplicate and foreign key errors but no check violation. _Affects: showing the broken rule next to the "Rules" list._
2. **Base type of a domain.** A domain column's `data_type` is the domain's name (`posint`), and its values follow the base type's encoding. Can the column object add `base_type` (or a `type_kind`: base, domain, enum, composite, range) so the console picks the right editor without a second lookup? _Blocks: domain columns get plain text until then._
3. **Bulk actions on composite keys.** `rows/bulk-update` and `rows/bulk-delete` take one `pk_column`. Is there, or will there be, a way to bulk edit or delete rows of a table with a composite key? _Until then, bulk actions are hidden on those tables._
4. **Size limits for writes.** Is there a maximum request body size or per-value size for `bytea`, `json`/`jsonb` and `text` in insert and update? What is returned when it is exceeded? _Blocks: the client-side size check for file replace and large text._
5. **Renewing composite-key locks.** Lock keys says a composite key is resolved from the customer database before each lookup. Does every 15-second `PUT .../rows/lock` heartbeat for a composite key therefore query the customer database? Could the body routes also accept the canonical `pk_value` the claim returned, so renewals stay in Redis as they do for single-column keys? _Affects: heartbeat cost and 503s on composite-key tables._
6. **Matching enum columns to enums.** `data_type` shows an enum by name, schema-qualified when outside the search path and quoted when needed (`other.color`, `"My Type"`). Does `GET /schema/{connection_id}/enums` return names in the same form, or as separate `schema` and `name` fields? _Affects: recognising enum columns reliably._
7. **Modifiers of array elements.** For array columns, `character_maximum_length`, `numeric_precision`, `numeric_scale` and `datetime_precision` are `null`. Does `element_type` keep the modifiers (`character varying(255)`, `numeric(10,2)`), and could the element's length and precision be sent as fields? _Affects: per-item length and precision checks in array editors._
