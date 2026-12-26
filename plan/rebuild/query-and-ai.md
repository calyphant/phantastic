# Query and AI

The SQL editor and the AI assistant. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/query.md`, `ai.md`, `sse-pubsub-websocket.md` (stream events), the `realtime-streams` skill.

## Query page (`/c/[connectionId]/query`)

**Layout**: editor on top (CodeMirror with SQL highlighting and completion from the schema list), results below, a side rail with History and Saved tabs. Tabs for several open queries are kept in the browser for that connection (a per-viewer convenience).

**Run**

- **Run** (`POST .../execute`) with `requested_limit` from the user's preference (`query_limit`), clamped by the server to the plan. Reads need workspace membership. Every other statement is accepted for owner, admin and editor only (`403 INSUFFICIENT_ROLE` with `required_role: "editor"`), with write scope, on a writable connection (`403 READ_ONLY_CONNECTION`; `403 ACCESS_UNVERIFIED` is retryable). A non-null `error` is a failed query shown in the results area, not an HTTP failure; `error_code` (`RLS_VIOLATION`, `MISSING_GRANT` or `READ_ONLY_SESSION`) adds the fix for that case: the policy that blocked it, the privilege to grant, or "this ran as a read".
- What a statement does decides where it goes (query.md, 2026-12-01, BREAKING). The console reads this from the answer, never from the SQL:

  | Effect         | Statements                                                                                                                        | Path                                                                                       |
  | -------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
  | read           | `SELECT`, `SHOW`, `EXPLAIN` without `ANALYZE` (not one that calls a side-effect function such as `pg_terminate_backend`, a write) | Runs on the editor's pool, read-only                                                       |
  | write          | `INSERT`, `UPDATE`, `DELETE`, `MERGE`, `COPY`, `SELECT ... FOR UPDATE`, `LOCK`                                                    | Runs on the editor's pool after confirmation                                               |
  | maintenance    | `VACUUM`, `ANALYZE`, `REINDEX`, `CLUSTER`, `REFRESH MATERIALIZED VIEW`, `CHECKPOINT`                                              | Runs on the pool after confirmation; refused during an apply (`409 APPLY_LOCK_CONTENTION`) |
  | schema, opaque | DDL, `GRANT`, `REVOKE`, `TRUNCATE`, `COMMENT`, `CREATE EXTENSION`, `SELECT ... INTO`, `DO`, `CALL`                                | Registered as a migration after confirmation (Schema changes below)                        |

- **Refusals** (`400`, before any confirmation; the editor shows each beside the SQL and keeps it): `UNPARSEABLE_SQL`, `SESSION_STATEMENT_NOT_SUPPORTED` and `TRANSACTION_CONTROL_NOT_SUPPORTED` (with `statement_index`, highlighted in the editor), `BATCH_TOO_LARGE` (with `statement_count`), `BATCH_STATEMENT_NOT_ALLOWED` (with `statement_index`: run that statement on its own), and on `stream` and `explain` `MULTI_STATEMENT_NOT_SUPPORTED` and `STREAM_READ_ONLY` (`QueryRefusalResponse`, a closed enum).
- **Batches**: several reads and DML statements run in one transaction. `results` holds one entry per statement (`status` `ok`, `error` or `skipped`), and the results area shows one tab per statement. `transaction: "rolled_back"` says plainly that nothing from the batch was kept, earlier `ok` statements included; the failing statement's tab opens. The row limit and the timeout cover the whole batch.
- **Schema changes**: a submission with any schema or opaque statement becomes one migration (`generated_by: "query_editor"`). The editor sends `base_schema_epoch` from the schema it last loaded and an `apply_mode` chosen with the same offer as the schema-change flow (`offeredModes`). The answer's `migration` is a `SchemaChangeResult`, rendered by the schema-change flow's result view: `applied` (the new epoch), `needs-review`, `blocked` with its `code` and `next_actions` (`STALE_SCHEMA` reloads the schema), `pending`, `queued`, `applying`, `refresh-needed`, `failed`, and `APPLY_LOCK_CONTENTION` with the migration's id (apply that migration later; never resend the SQL). Every non-`applied` answer links to the migration on the connection's migrations page. The old "writes here bypass migrations" notice is removed: schema changes no longer bypass them.
- Results: a virtualised grid from `columns` and `rows`, `row_count` (never `rows.length`), `duration_ms`, and "Showing the first N rows" when `truncated`.
- Values are shown in the same encodings as the spreadsheet (`bigint` and `numeric` as strings, timestamps as ISO 8601), with the same masking.
- **Run all rows** (`POST .../stream`, SSE, reads only, 5 per minute, no row or byte cap beyond the plan's time limit), read with `readSse(response, "query")` against the published `QueryStreamEvent`: `meta` carries the backend `pid`, `chunk` appends rows, `done` ends, and failures arrive as an `error` event after HTTP 200. Anything but a single read is refused with a `400` (`STREAM_READ_ONLY`, `MULTI_STATEMENT_NOT_SUPPORTED`), and the button points to Run. **Cancel** sends `POST .../cancel` with that `pid` and shows the answer's message. The stream is closed on cancel, page leave and tab close.
- **Timeouts** count against the user: 20 in one hour flags the account. After a timeout the console says so and suggests narrowing the query.

**Confirmation**

- Which statements ask (query.md, 2026-12-01): every statement that is not a read, a plain `INSERT` included. The risk level only changes the warning. The console decides nothing: it shows whatever the `409` says.
- The first send has no token. A `409 CONFIRMATION_REQUIRED` runs nothing; its `detail` carries `confirm_token`, `expires_in_seconds`, `statement_class`, `risk_level`, `risk_reasons`, `governed_by` and `statement_indexes`.
- `governed_by: "query"` (writes and maintenance) is a 300-second token bound to the SQL; `"migration"` (schema changes) is a 600-second token bound to the SQL, `apply_mode` and `base_schema_epoch`. The dialog's countdown comes from `expires_in_seconds`, and changing any of the bound fields closes the dialog and drops the token.
- The confirm dialog shows the SQL with the statements in `statement_indexes` marked, the class, the risk level and reasons, and the countdown. Destructive and security-sensitive statements need a typed confirmation. Confirm resends the exact same request with the token.
- `409 CONFIRMATION_INVALID` (expired, used or request changed) comes with a fresh token: the dialog reopens with it and says the earlier one expired. It never resends on its own.
- `503 CONFIRMATION_UNAVAILABLE`: anything that is not a read cannot run right now; reads still work. The error says to try again shortly.
- `403 INSUFFICIENT_ROLE` and `403 READ_ONLY_CONNECTION` are shown in the results area with the reason; the Run button stays enabled for reads.
- The token lives in the dialog's state only, never in history, drafts or the URL.

**Explain**

- **Explain** and **Explain analyze** (`POST .../explain`): a plan tree from the JSON plan with the text plan beside it. "Analyze" runs the query and rolls it back, so it goes through the same write rules and takes the same `confirm_token`. It refuses a schema change with `400 SCHEMA_CHANGE_NOT_EXPLAINABLE`, and the editor offers plain Explain instead.
- **Explain with AI** calls `POST /ai/{id}/explain` (SSE) and opens the AI panel with the streamed answer (`POST /query/{id}/explain-ai` is deprecated, Q100).

**Chart**: a Chart tab on results. `POST .../describe` returns each column's kind; numeric columns can be values, temporal columns the time axis, categorical columns groups. Chart choices follow the `dataviz` skill.

**History and saved**

- History (`GET .../history`): the user's own runs on this connection, newest first, with duration, rows and failures; click to load into the editor; "Clear history" confirms.
- Saved (`GET`/`POST .../saved`, `DELETE .../saved/{id}`): name, description, tags; returns queries where `is_public = true` or created by the caller; `is_owner` gates the Delete button (others get 404).

## AI panel

One slide-in panel available on every connection page, as decided. It knows which page opened it and passes that as context.

| Ask                                     | Route                                                                         | Result lands                                                                                                      |
| --------------------------------------- | ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Write SQL from a sentence               | `POST /ai/{id}/sql` (SSE, `chunk.text`)                                       | In the query editor, never run automatically                                                                      |
| Explain this SQL                        | `POST /ai/{id}/explain` (SSE; an `error` event may carry `status`)            | In the panel                                                                                                      |
| Optimise this query                     | `POST /ai/{id}/optimize`                                                      | Cards: index SQL, rewrite diff, warnings                                                                          |
| Ask about a table, a result or an error | `POST /ai/{id}/task/stream` (SSE), or `POST .../task` for a structured answer | In the panel, with evidence and confidence                                                                        |
| Propose a schema change                 | `POST /ai/{id}/schema-change`                                                 | Into the schema-change flow (`dry_run: true` returns `SqlPreviewResponse`). Never applied from the panel directly |
| Save AI SQL as a migration              | `POST /ai/{id}/sql/migration`                                                 | A pending migration on the timeline, with conflicts shown                                                         |
| Chat                                    | `/ai/{id}/chat/sessions`, `POST /ai/chat/sessions/{s}/turn` (SSE)             | Conversation history in the panel; only when `GET /ai/status` reports `chat_enabled: true`                        |

**Rules**

- **Availability**: `GET /ai/status` on app load. When `available` is `false`, every AI entry point is hidden. When `chat_enabled` is `false`, chat UI is hidden without probing `/chat/*`.
- **Quota**: `GET /ai/quota` shows units left today and when they reset. A request costs 1 unit, or 3 with the thinking model (a switch in the panel shows the cost). At zero, AI buttons are disabled with the reset time; a 429 from any AI route says the same (honouring `Retry-After`).
- **Schema cache**: `ConnectionResponse.schema_cache_ready` (populated on `GET /connections` and `GET /connections/{id}`, defaults to `false` on mutations) is a pre-flight signal before NL→SQL. AI routes still answer `400 SCHEMA_CACHE_NOT_READY` while the cache is not ready; the panel says "AI is still learning this database's schema" instead of an error.
- **Nothing AI produces runs by itself.** SQL goes into the editor (fences stripped server-side, still untrusted), schema changes into the preview flow, migrations onto the timeline as pending.
- **Streams** use the one SSE parser (`readSse(response, "ai")`, against the published `AiStreamEvent`), close on panel close or page leave, and show partial text as it arrives.

## Roles

- Query: authenticated workspace members (share-link guests included) can run reads; writes, maintenance and schema changes require `editor`+. History is per user; saved queries return `is_public` or caller-owned rows, and `is_owner` gates Delete.
- AI: read/assist routes (`quota`, `sql`, `explain`, `optimize`, `task`, `task/stream`, chat) allow any authenticated workspace member with connection access (guests included). Mutations (`schema-change` including `dry_run`, and `sql/migration`) require `editor`+ role and `write`+ API-key scope.

## Backend answers

The confirmation flow, which statements the editor may run and for whom, batches and schema changes through the migration registry (above, c79dc60); the stream has no row or byte cap, runs reads only and is limited to 5 a minute; every stream's events are published schemas; Q94–Q101 answered in `ac9fced` (enums, `is_owner`, `chat_enabled`, guest read-only, `schema_cache_ready`, `SqlPreviewResponse` on AI dry-run, `explain-ai` deprecated, `Retry-After` and fence stripping).
