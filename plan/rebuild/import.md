# Import wizard

Loading a CSV, JSON or Excel file into a table, creating the table or its missing columns on the way. Lives at `/w/[ws]/c/[connectionId]/tables/import`, opened from the Tables list ("Import") and from a table's spreadsheet ("Import into this table"). Routes are placed in [routes.md](./routes.md).

Sources: `src/docs/api/tables.md` (the import routes, value encoding, the 5 MiB `import/chunk` body cap and row caps), the schema-change flow in [schema.md](./schema.md), field rules in [spreadsheet.md](./spreadsheet.md).

## Steps

```
file -> target -> mapping -> schema (only when needed) -> upload -> done
                                                         \-> cancelled | failed
```

1. **File.** Drop or pick a file. It is parsed in the browser, never sent whole: CSV (delimiter, quote and header row detected and editable), JSON (an array of objects, or newline-delimited), Excel (first sheet by default, sheet picker). Parsing runs in a Web Worker so large files do not freeze the page. Shows row count, column count and the first 50 rows.
2. **Target.** Schema (dropdown) and table: an existing table, or a new table name (identifier rules: letters, digits and underscores only, checked as typed).
3. **Mapping.** One row per file column: target column (existing column, new column, or skip), and for new columns a type. Types are suggested from the data (integers, decimals, booleans, ISO dates and timestamps, UUIDs, JSON, otherwise text) and always editable. For an existing table, each column's metadata from `GET /schema/{id}/tables/{table}` drives checks: columns the database computes (`is_updatable: false`) cannot be targets, masked columns can be written but not previewed, enum columns check values against the enum. A sample of each column is checked against its target type with the same rules as the spreadsheet's field editors, and problems are listed per column with row numbers before anything is sent. Optional: indexes to create after the load.
4. **Init** (`POST /tables/{id}/import/init`) with the table, the mapped columns, `total_expected_rows`, `column_definitions` for anything new, the indexes, and `base_schema_epoch`.
   - `ready_for_chunks`: go to upload with the `import_session_id`.
   - `schema_changes_required`: go to the schema step.
5. **Schema step** (only when needed). Each `required_schema_changes` offer (`create_table`, `add_missing_columns`) runs through the shared schema-change flow: dry-run preview of the SQL and risk, then apply. The import cannot load rows until the change is applied, so the wizard applies with `apply_mode: "now"` when the governance policy allows it; when the policy requires review, it sends `review_required`, says the import will wait for approval, and offers to come back once it is applied. The values are the shared `ApplyMode`; `manual` does not exist. After the change is applied, init is called again with the same body for a session id.
6. **Upload.** Rows are sent in chunks (`POST .../import/chunk`) with a running `chunk_index`, in order, one at a time:
   - A chunk holds at most `chunk_size_limit` rows (5,000) **and** stays under the 5 MiB request cap: the wizard measures each chunk's encoded size and splits it further when needed, so wide rows never hit 413.
   - Values are converted to the documented wire forms (`bigint` and `numeric` as strings, ISO 8601 dates and timestamps, base64 for `bytea`, JSON text for `json`).
   - A progress bar shows rows sent of total, with the rate and time left. "Pause" stops after the current chunk; "Cancel" stops and calls `complete` to free the import slot.
7. **Complete** (`POST .../import/complete`), then, when indexes were chosen, `POST .../import/schema/add-post-import-indexes` through the schema-change flow.
8. **Done.** Rows imported, time taken, link to the table's spreadsheet. A `schema_changed` event refreshes the Tables list for everyone.

## Failures during upload

| Answer                                            | What the wizard does                                                                                      |
| ------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| 400 (type coercion, bad column)                   | Stop; show the chunk's row range and the message; the user can fix the mapping and resume from that chunk |
| 402 (plan row cap for this table this hour)       | Stop; rows sent so far stay; show the cap, when it frees, and a link to plans; call `complete`            |
| 404 (session expired, 1 hour after init)          | Stop; offer a new session that sends only the rows not yet accepted (see Resuming)                        |
| 409 foreign key violation                         | Stop; show the constraint and row range                                                                   |
| 409 `IMPORT_SCHEMA_NOT_READY`                     | The schema change is not applied yet; return to the schema step                                           |
| 413                                               | Should not happen after byte sizing; split the chunk in two and retry once                                |
| 429 (60 a minute, or too many concurrent imports) | Wait the `Retry-After` time and continue; for the concurrency limit, say another import is running        |
| 500                                               | Stop; the chunk's transaction rolled back, so resuming from it is safe                                    |

Each chunk is one transaction, so a failed chunk inserted nothing and resuming from it does not duplicate rows. Chunks already accepted stay in the table; the done screen says how many.

## Resuming

There is no resume on the server: `init` always makes a new session, and a session lasts 3600 seconds from init whatever the chunks do. The wizard resumes on its own:

- It keeps the sum of `inserted` from every accepted chunk. Those rows are committed and stay in the table.
- A new session sends only the rows after that count, with `chunk_index` restarting at 0 (the server only echoes it).
- A chunk with no answer (network loss) is unknown: it may have committed. The wizard does not resend it blindly. It says so and offers to resend only when the table has a unique key, since otherwise a resend duplicates rows.
- `complete` is called on an expired session too, since it frees the slot; a new `init` also frees slots held by expired sessions.
- The plan's row cap is metered per table over one hour across all sessions, so rows from the expired session still count. The wizard shows what is left of the cap before resuming, and a `402` means the cap for this table is used up for the hour.
- Long imports warn before starting when the file will clearly not fit in an hour at the measured rate.

## Rules

- **Leaving the page** asks for confirmation while uploading, and cancelling calls `complete` so the slot is freed rather than held for the hour.
- **One import per tab**; the session id and the count of accepted rows are kept in the page so a resumed upload continues from the right place.
- **Roles**: editor and above on a writable connection; the button is disabled with the reason otherwise. Plan limits on imported rows are shown on the mapping step when known.
- **Nothing is guessed silently**: inferred types are suggestions the user sees and can change before anything is created.

## Backend answers

- **`apply_mode`**: the shared `ApplyMode`; `manual` returns 422.
- **Expired sessions**: no resume; the client tracks accepted rows. The row meter is per table over one hour across sessions, and completing an expired session frees its slot (both fixed in 45a996d).
