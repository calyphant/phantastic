# Query and AI

The SQL editor and the AI assistant. Routes are placed in [routes.md](./routes.md); this file says how they behave together.

Sources: `src/docs/api/query.md`, `ai.md`, `sse-pubsub-websocket.md` (stream events), the `realtime-streams` skill.

## Query page (`/c/[connectionId]/query`)

**Layout**: editor on top (CodeMirror with SQL highlighting and completion from the schema list), results below, a side rail with History and Saved tabs. Tabs for several open queries are kept in the browser for that connection (a per-viewer convenience).

**Run**

- **Run** (`POST .../execute`) with `requested_limit` from the user's preference (`query_limit`), clamped by the server to the plan. Reads need workspace membership. Writes and DDL are accepted for owner, admin and editor; share-link guests get 403 and a read-only connection answers `CONNECTION_READ_ONLY`. DDL, `DELETE` or `UPDATE` without a `WHERE`, and SQL the backend cannot parse need a single-use confirm token: the console shows the statement and the reason, and resends with `confirm_token` (open question 1 asks how the token is delivered). DDL is refused while an apply holds the connection's lock. Writes here bypass migrations and approvals, so the editor shows a permanent notice saying so. A non-null `error` (and `error_code`) is a failed query shown in the results area, not an HTTP failure.
- Results: a virtualised grid from `columns` and `rows`, `row_count` (never `rows.length`), `duration_ms`, and "Showing the first N rows" when `truncated`.
- Values are shown in the same encodings as the spreadsheet (`bigint` and `numeric` as strings, timestamps as ISO 8601), with the same masking.
- **Run all rows** (`POST .../stream`, SSE, in a read-only transaction, 5 per minute, no row or byte cap beyond the plan's time limit): `meta` carries the backend `pid`, `chunk` appends rows, `done` ends, and failures arrive as an `error` event after HTTP 200. **Cancel** sends `POST .../cancel` with that `pid` and shows the answer's message. The stream is closed on cancel, page leave and tab close.
- **Timeouts** count against the user: 20 in one hour flags the account. After a timeout the console says so and suggests narrowing the query.

**Explain**

- **Explain** and **Explain analyze** (`POST .../explain`): a plan tree from the JSON plan with the text plan beside it. "Analyze" runs the query, so it confirms first when the statement is not a read.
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

## Open backend questions

1. **How a write asks for confirmation.** `ExecuteRequest` takes `confirm_token`, and `ExecuteResponse` has `error_code` but no token field. When a DDL or unqualified write needs confirmation, what comes back: which `error_code`, and where is the token?

Answered by the backend: which statements the editor may run and for whom (above); the stream has no row or byte cap, is read-only and limited to 5 a minute.
