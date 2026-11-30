# Query and AI

The SQL editor and the AI assistant. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/query.md`, `ai.md`, `sse-pubsub-websocket.md` (stream events), the `realtime-streams` skill.

## Query page (`/c/[connectionId]/query`)

**Layout**: editor on top (CodeMirror with SQL highlighting and completion from the schema list), results below, a side rail with History and Saved tabs. Tabs for several open queries are kept in the browser for that connection (a per-viewer convenience).

**Run**

- **Run** (`POST .../execute`) with `requested_limit` from the user's preference (`query_limit`), clamped by the server to the plan. Reads need workspace membership. Writes and DDL are accepted for owner, admin and editor; share-link guests get 403 and a read-only connection answers `CONNECTION_READ_ONLY`. Every DDL statement, SQL the backend cannot parse, and risky writes (`DELETE` or `UPDATE` without a `WHERE`, `TRUNCATE`, `DROP`, `DO`, broad `GRANT`) need confirmation; see Confirmation below. DDL is refused while an apply holds the connection's lock (`409 APPLY_LOCK_CONTENTION`). Writes here bypass migrations and approvals, so the editor shows a permanent notice saying so. A non-null `error` is a failed query shown in the results area, not an HTTP failure; `error_code` (`RLS_VIOLATION`, `MISSING_GRANT` or `READ_ONLY_SESSION`) adds the fix for that case: the policy that blocked it, the privilege to grant, or "this ran as a read".
- Results: a virtualised grid from `columns` and `rows`, `row_count` (never `rows.length`), `duration_ms`, and "Showing the first N rows" when `truncated`.
- Values are shown in the same encodings as the spreadsheet (`bigint` and `numeric` as strings, timestamps as ISO 8601), with the same masking.
- **Run all rows** (`POST .../stream`, SSE, in a read-only transaction, 5 per minute, no row or byte cap beyond the plan's time limit): `meta` carries the backend `pid`, `chunk` appends rows, `done` ends, and failures arrive as an `error` event after HTTP 200. **Cancel** sends `POST .../cancel` with that `pid` and shows the answer's message. The stream is closed on cancel, page leave and tab close.
- **Timeouts** count against the user: 20 in one hour flags the account. After a timeout the console says so and suggests narrowing the query.

**Confirmation**

- Which statements ask (query.md, 2026-11-30): every `ddl` and `unknown` statement, and any risky write. Classification fails closed, so `MERGE`, `COPY` and a statement with a data-modifying `WITH` now ask too (`COPY ... PROGRAM` is `security_sensitive`), and an unrecognised statement is `risky`. The console decides nothing: it shows whatever the `409` says.
- The first send has no token. A `409 CONFIRMATION_REQUIRED` runs nothing; its `detail` carries `confirm_token`, `expires_in_seconds` (300), `statement_class`, `risk_level` and `risk_reasons`.
- The confirm dialog shows the SQL, the class, the risk level and reasons, and a countdown. Destructive and security-sensitive statements need a typed confirmation. Confirm resends the exact same SQL with the token.
- The token is single-use and bound to the user, the connection and the SQL text. Editing the SQL while the dialog is open closes it and drops the token.
- `409 CONFIRMATION_INVALID` (expired, used or SQL changed) comes with a fresh token: the dialog reopens with it and says the earlier one expired. It never resends on its own.
- `503 CONFIRMATION_UNAVAILABLE`: risky SQL cannot run right now; reads still work. The error says to try again shortly.
- `403 INSUFFICIENT_ROLE` (a write by a viewer or a share-link guest, `required_role: "editor"`) and `403 READ_ONLY_CONNECTION` are shown in the results area with the reason; the Run button stays enabled for reads. These replaced `QUERY_WRITE_FORBIDDEN` and `CONNECTION_READ_ONLY` on 2026-11-22 (query.md, BREAKING).
- The token lives in the dialog's state only, never in history, drafts or the URL.

**Explain**

- **Explain** and **Explain analyze** (`POST .../explain`): a plan tree from the JSON plan with the text plan beside it. "Analyze" runs the query, so it goes through the same write rules and takes the same `confirm_token`.
- **Explain with AI** (`POST .../explain-ai`) opens the AI panel with the answer.

**Chart**: a Chart tab on results. `POST .../describe` returns each column's kind; numeric columns can be values, temporal columns the time axis, categorical columns groups. Chart choices follow the `dataviz` skill.

**History and saved**

- History (`GET .../history`): the user's own runs on this connection, newest first, with duration, rows and failures; click to load into the editor; "Clear history" confirms.
- Saved (`GET`/`POST .../saved`, `DELETE .../saved/{id}`): name, description, tags; anyone in the workspace sees them, only the author can delete (others get 404, shown as "You can only delete your own").

## AI panel

One slide-in panel available on every connection page, as decided. It knows which page opened it and passes that as context.

| Ask                                     | Route                                                                         | Result lands                                                                               |
| --------------------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Write SQL from a sentence               | `POST /ai/{id}/sql` (SSE, `chunk.text`)                                       | In the query editor, never run automatically                                               |
| Explain this SQL                        | `POST /ai/{id}/explain` (SSE; an `error` event may carry `status`)            | In the panel                                                                               |
| Optimise this query                     | `POST /ai/{id}/optimize`                                                      | Cards: index SQL, rewrite diff, warnings                                                   |
| Ask about a table, a result or an error | `POST /ai/{id}/task/stream` (SSE), or `POST .../task` for a structured answer | In the panel, with evidence and confidence                                                 |
| Propose a schema change                 | `POST /ai/{id}/schema-change`                                                 | Into the schema-change flow: preview, risk, confirm. Never applied from the panel directly |
| Save AI SQL as a migration              | `POST /ai/{id}/sql/migration`                                                 | A pending migration on the timeline, with conflicts shown                                  |
| Chat                                    | `/ai/{id}/chat/sessions`, `POST /ai/chat/sessions/{s}/turn` (SSE)             | Conversation history in the panel; only when chat is enabled                               |

**Rules**

- **Availability**: `GET /ai/status` on app load. When AI is off, every AI entry point is hidden.
- **Quota**: `GET /ai/quota` shows units left today and when they reset. A request costs 1 unit, or 3 with the thinking model (a switch in the panel shows the cost). At zero, AI buttons are disabled with the reset time; a 429 from any AI route says the same.
- **Schema cache**: AI routes answer 400 while the connection's schema cache is not ready; the panel says "AI is still learning this database's schema" instead of an error.
- **Nothing AI produces runs by itself.** SQL goes into the editor, schema changes into the preview flow, migrations onto the timeline as pending.
- **Streams** use the one SSE parser, close on panel close or page leave, and show partial text as it arrives.

## Roles

- Query: anyone with access to the connection can run; history is per user; saved queries are shared in the workspace.
- AI: editor and above for actions that create things (schema change, migration); explain and chat follow the route's own gate.

## Backend answers

The confirmation flow (above); which statements the editor may run and for whom; which statements the editor may run and for whom (above); the stream has no row or byte cap, is read-only and limited to 5 a minute.
