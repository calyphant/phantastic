# Spreadsheet and table structure

How a table's data is browsed and edited (`/tables/[schema]/[table]`), and how its structure is reached from there. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/tables.md`, `src/docs/api/schema-editor.md` (`GET /{connection_id}/tables/{table_name}`, `GET /{connection_id}/enums`), and the static column-type catalogue.

## Where a table's structure lives

The structure views (Columns, Indexes, Constraints, Relationships, Security, Definition) are built once and shown in two places:

- **Schema table page** `/schema/[schema]/[table]`: the full page, one tab per view. A "Browse data" link goes to the spreadsheet.
- **Structure panel** on the spreadsheet: a slide-in panel that pushes the grid aside, with the same tabs and an "Open in Schema" link. The grid keeps its filters, selection and unsaved edits while it is open.
- **Column header menu** on the spreadsheet: rename, change type, add index on this column, mask. Each opens the shared schema-change panel.

Both places read `GET /schema/{id}/tables/{table}` through one query, so they never disagree. Masked (sensitive) columns are set in the Security tab, since they change what the grid shows.

## Editing

| Where                                 | Used for                                                                                                                             |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Inline in a cell                      | Short text, numbers, booleans, enums. Enter saves, Esc cancels.                                                                      |
| Row panel (slide-in, pushes the grid) | New row, whole-row edit, and any cell whose editor needs room: dates, foreign keys, JSON, arrays. "Save" and "Save and add another". |

- Editing an existing row claims its lock (`POST .../rows/{pk}/lock`), renews it about every 15 seconds (`PUT`) and releases it on save or cancel (`DELETE`). The lock expires 30 seconds after renewals stop. A new row needs no lock.
- Insert sends `data` with `base_schema_epoch`. Update sends only the changed columns in `data`, plus `row_version` with the values last read and the epochs.
- Inline cells and the row panel use the same field editors, so validation is the same everywhere.

## Field editors

Chosen from the column's `data_type`, `nullable`, `default`, `is_primary_key`, the table's `foreign_keys` and `check_constraints`, and the workspace's enums.

| Column                          | Editor                                                                                                                                            | Client check                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| Foreign key (any type)          | Searchable dropdown over the referenced table: `POST .../{ref_table}/rows/query` with `ilike`, 20 at a time, showing the key and a readable label | Only values from the list. A multi-column key is one choice that fills every column of the key. |
| Enum                            | Select of its values                                                                                                                              | Only listed values                                                                              |
| `boolean`                       | Switch; three-way (true, false, null) when nullable                                                                                               |                                                                                                 |
| `smallint`, `integer`           | Number input                                                                                                                                      | Whole number within the type's range                                                            |
| `bigint`                        | Number input, value kept as a string                                                                                                              | Within range. A JS number loses digits past 2^53.                                               |
| `numeric(p,s)`                  | Decimal input, value kept as a string                                                                                                             | Precision and scale from the type; never a float                                                |
| `real`, `double precision`      | Number input                                                                                                                                      |                                                                                                 |
| `text`, `varchar(n)`, `char(n)` | Text input; text area for long text                                                                                                               | Length up to `n`                                                                                |
| `uuid`                          | Text input, with "Generate" when the column has no default                                                                                        | UUID format                                                                                     |
| `date`                          | Calendar                                                                                                                                          |                                                                                                 |
| `timestamp`                     | Calendar and time                                                                                                                                 |                                                                                                 |
| `timestamptz`                   | Calendar, time and a visible time zone                                                                                                            | Sent as ISO 8601 with the offset                                                                |
| `time`                          | Time picker                                                                                                                                       |                                                                                                 |
| `interval`                      | Amount and unit                                                                                                                                   |                                                                                                 |
| `json`, `jsonb`                 | Code editor (CodeMirror)                                                                                                                          | Must parse                                                                                      |
| Arrays (`type[]`)               | List of the element's editor                                                                                                                      | Each item checked as the element type                                                           |
| `inet`, `cidr`, `macaddr`       | Text input                                                                                                                                        | Format check                                                                                    |
| `bytea`, `vector`               | Read-only preview                                                                                                                                 |                                                                                                 |
| Anything else                   | Plain text, labelled as unchecked                                                                                                                 | The server decides                                                                              |

## Rules for every editor

- **Empty, NULL and DEFAULT are different.** A column with a default shows it (`Default: now()`); left untouched, it is left out of `data` so the database fills it. NULL is an explicit choice, offered only on nullable columns. An empty string is a value.
- **Primary key** is editable on a new row and locked on an existing one.
- **Masked columns** (shown as `••••••`) are read-only and never sent back, so a save cannot overwrite the real value.
- **Check constraints** are shown as a hint with their expression. The browser does not evaluate SQL; the server decides.
- **Server errors land on the field.** A duplicate key or foreign key error (409, with `constraint` and, on insert, `column`) is shown on that field. A stale-row conflict (409, `conflicts: [{column, expected, actual}]`) shows your value and the live value side by side per column, and you choose.

## Grid states

The grid holds fetched rows in TanStack Query and unsaved edits in a separate layer keyed by primary key. A refetch, including one triggered by another user's change over the socket, never overwrites a cell being edited.

**Table**

| State                                    | Source                                                     | What the user sees                                             |
| ---------------------------------------- | ---------------------------------------------------------- | -------------------------------------------------------------- |
| Loading, empty, empty because of filters | `rows/query`                                               | Skeleton; empty state; "No rows match" with clear filters      |
| No primary key                           | `GET .../pk` returns `pk_column: null`                     | Rows readable; edit, delete and lock disabled, with the reason |
| Cannot write                             | `READ_ONLY_CONNECTION`, or role viewer or share-link guest | Grid read-only, with the reason                                |
| Pending schema changes                   | `pending_schema_changes` from `GET .../pk`                 | Banner for this table                                          |
| Structure changed underneath             | 409 `STALE_SCHEMA`, or a `schema_changed` socket event     | Writes blocked until refresh; structure and rows refetched     |
| Connection asleep or unreachable         | connection `status`                                        | Banner with "Wake up" (`POST /connections/{id}/ping`)          |

**Row**

| State                        | Source                                                                                  | What the user sees                                         |
| ---------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Clean                        |                                                                                         |                                                            |
| Being edited by me           | lock claimed                                                                            | Row marked; heartbeat running                              |
| Being edited by someone else | `GET .../locks`, `row_lock_claimed` / `row_lock_released` events, 409 `RowLockConflict` | Who (`holder.user_email`) and since when; editing disabled |
| Unsaved edits                | edit layer                                                                              | Changed cells marked; save and discard                     |
| Saving                       | request in flight                                                                       | Row busy; second submit blocked                            |
| Saved                        | 200                                                                                     | Toast with undo (`POST .../undo`)                          |
| Conflict                     | 409 `StaleRowError`                                                                     | Per-column mine against live; choose                       |
| Rejected                     | 409 duplicate or foreign key error                                                      | Error on the field                                         |
| Deleting                     | `DELETE .../rows/{pk}` with `confirmed=false`, then `true`                              | Preview, then confirm                                      |

**Cell**: masked, invalid input, unsaved edit.

**Bulk and export**

| State                                                      | Source                                                                     |
| ---------------------------------------------------------- | -------------------------------------------------------------------------- |
| Selection, preview with per-row conflicts, running, result | `rows/bulk-update`, `rows/bulk-delete` with `confirmed=false`, then `true` |
| Output cut off at the plan's limit                         | `X-Export-Truncated-At` header on export                                   |
| Loading all rows, with progress and cancel                 | `GET .../stream` (SSE)                                                     |

## Open backend questions

These decide parts of the editor table above. Until each is answered, the affected editor falls back to plain text that the server validates.

1. **Format of `data_type`.** In `GET /schema/{connection_id}/tables/{table_name}`, what exactly is `columns[].data_type`? Is it `format_type()` output with modifiers (`character varying(255)`, `numeric(10,2)`, `timestamp(3) with time zone`), the `information_schema` name without modifiers, or `udt_name` (`varchar`, `int4`, `_text`)? How are arrays, enums, domains and types from other schemas written? If modifiers are left out, can the response add `max_length`, `numeric_precision`, `numeric_scale` and `datetime_precision`? _Blocks: length, precision and scale checks; recognising arrays and enums._
2. **Identity and generated columns.** Does the column shape say whether a column is an identity column (`ALWAYS` or `BY DEFAULT`) or generated (`GENERATED ALWAYS AS ... STORED`)? If not, can it add `identity` and `generated` (or `is_updatable`)? What does `POST .../rows` do today if `data` includes a `GENERATED ALWAYS` column? _Blocks: hiding columns that cannot be written._
3. **Wire format of values.** In `rows/query` responses and in `data` for insert and update, how are `bigint`, `numeric`, `timestamp`, `timestamptz`, `date`, `time`, `interval`, `bytea`, `json`/`jsonb`, arrays, `uuid` and `vector` encoded? Are `bigint` and `numeric` sent as strings or JSON numbers? Are timestamps always ISO 8601, and is `timestamptz` always returned in UTC? _Blocks: every editor's parse and send rules._
4. **Omitted key, null and DEFAULT.** On insert, does a column left out of `data` get its database default, and does `null` always mean SQL NULL? Is there any way to send DEFAULT explicitly on update? _Blocks: the empty, NULL and DEFAULT rule._
5. **Masked columns on write.** If an update leaves a masked column out of `data`, is the stored value guaranteed untouched? What should `row_version` hold for a masked column: leave it out, or send `••••••`? Can a row with a masked column be inserted, and can its masked column be set? _Blocks: editing rows that contain masked columns._
6. **Composite and non-integer primary keys.** `GET .../pk` returns a single `pk_column`. How is a table with a multi-column primary key reported, and how is `{pk_value}` written in the URL for it? For `text` or `uuid` keys with characters such as `/`, `%` or spaces, is the value URL-encoded and decoded on your side? _Blocks: editing, deleting and locking rows on those tables._
7. **Label column for foreign keys.** Is there, or could there be, metadata naming a table's display column (for example `orders` shows `number`, `users` shows `email`) so the foreign key dropdown shows something readable? If not, the console will use the first text column that is not the key and let each user change it. Also: does `ilike` work on non-text columns, or does the dropdown need a text column to search? Are there rate limits on `rows/query` that a type-ahead (one request per pause in typing) would hit? _Blocks: the foreign key dropdown's label and search._
8. **Check constraint shape.** What does each item of `check_constraints` contain: name and the expression text, and in what form (`pg_get_constraintdef` output)? _Affects: the hint shown on the field._
