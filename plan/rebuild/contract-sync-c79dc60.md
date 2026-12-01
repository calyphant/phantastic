# Contract sync c79dc60 (2026-12-01)

Commit c79dc60 updated `openapi.json` and seven domain docs (`query.md`, `migrations.md`, `audit.md`, `connections.md`, `sse-pubsub-websocket.md`, `tables.md`, `ai.md`). The client in `src/lib/api/generated` was regenerated from it. This file maps every change to what the console did about it.

It answers backend questions 31, 32 and 33 ([backend-questions.md](./backend-questions.md)) and raises 76.

## Schema changes in `openapi.json`

| Change                                                                                                                                                                                                                                                                                                   | Kind                      | Console                                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `ExecuteRequest` gains `apply_mode` (default `now`) and `base_schema_epoch`                                                                                                                                                                                                                              | Added                     | Planned in [query-and-ai.md](./query-and-ai.md) (Schema changes). No query editor exists yet.                                                                                                                                                                                                                                                                                        |
| `ExecuteResponse` gains `results` (`StatementResult[]`), `transaction` (`committed`, `rolled_back`) and `migration` (`SchemaChangeResult`)                                                                                                                                                               | Added                     | Planned in query-and-ai.md (Batches, Schema changes).                                                                                                                                                                                                                                                                                                                                |
| `StatementResult`                                                                                                                                                                                                                                                                                        | New schema                | Planned: one results tab per statement.                                                                                                                                                                                                                                                                                                                                              |
| `ConfirmationDetail` requires `governed_by` (`query`, `migration`) and `statement_indexes`                                                                                                                                                                                                               | Breaking                  | Planned in query-and-ai.md (Confirmation). The built confirm-token feature (`src/lib/features/confirm`) reads `confirm_token` and `expires_in_seconds` only, so it is unaffected.                                                                                                                                                                                                    |
| `QueryRefusalResponse`, `QueryRefusalDetail`: `400` codes `UNPARSEABLE_SQL`, `SESSION_STATEMENT_NOT_SUPPORTED`, `TRANSACTION_CONTROL_NOT_SUPPORTED`, `STREAM_READ_ONLY`, `MULTI_STATEMENT_NOT_SUPPORTED`, `SCHEMA_CHANGE_NOT_EXPLAINABLE`, `BATCH_TOO_LARGE`, `BATCH_STATEMENT_NOT_ALLOWED`              | New schemas               | Planned in query-and-ai.md (Refusals, Explain).                                                                                                                                                                                                                                                                                                                                      |
| `QueryStreamEvent` (`meta`, `chunk`, `error`, `done`), `TableStreamEvent` (`chunk`, `done` with `truncated`, `error`), `AiStreamEvent` (`chunk`, `done`, `error` with `status`) and their 10 event schemas, referenced by `x-sse-item-schema` on the 4 AI streams, the query stream and the table stream | New schemas (question 31) | Done. `readSse(response, stream)` in `src/lib/api/sse.ts` checks each event against its union, skips unknown types, throws `STREAM_MALFORMED` for a known event that does not match and `STREAM_ERROR` for an `error` event, and yields `done` last. Re-exported from `#lib/api/index.ts` with `SseEvent`, `SseMessage`, `SseStream`. [foundations.md](./foundations.md) F6 updated. |
| `QueryExecuteMeta` requires `attempt_id` (uuid or `null`)                                                                                                                                                                                                                                                | Breaking                  | Done. Fixture `src/lib/testing/api/fixtures/teams.ts` updated.                                                                                                                                                                                                                                                                                                                       |
| `QueryOutcomeAuditEntry`, `QueryOutcomeMeta`: action `query.outcome` (`ok`, `error`, `rolled_back`, `registered`, `refused`)                                                                                                                                                                             | New action                | Done. Renderer in `src/lib/features/workspace/audit/entries.ts` (the typed table failed `pnpm check` until it was added), 5 messages in `en` and `de`, and a fixture row. `registered` and `refused` link to the connection's migrations.                                                                                                                                            |
| `MigrationAppliedMeta.generated_by` gains `query_editor`                                                                                                                                                                                                                                                 | Added                     | No console map covers it yet; [migrations.md](./migrations.md) lists it for the origin badge.                                                                                                                                                                                                                                                                                        |
| `source_action` gains `query_editor_sql` on `MigrationResponse`, `MigrationProjectionItem`, `PendingSchemaChange`, `ProjectionSource`, `SchemaChangedEvent`, `TableSchemaEpochChangedEvent`, `ConnectionCapabilitiesChangedEvent`, `MigrationApplyStartedEvent`, `PolicyMetadataRefreshRequiredEvent`    | Added                     | No console map covers `source_action`; nothing to change.                                                                                                                                                                                                                                                                                                                            |
| `TestConnectionResponse.error_code` gains `UNRESOLVABLE_HOST` and `BLOCKED_HOST`                                                                                                                                                                                                                         | Added (question 32)       | Done (see Connections below).                                                                                                                                                                                                                                                                                                                                                        |
| `POST /connections/{id}/baseline/reonboard` declares `409` with `ConnectionResponse`                                                                                                                                                                                                                     | Added (question 33)       | Done (see Connections below).                                                                                                                                                                                                                                                                                                                                                        |
| `AuditListResponse`, `AdminAuditLogResponse`, `ExportUserAuditLog`, `ExportWorkspaceAuditLog` include `QueryOutcomeAuditEntry`                                                                                                                                                                           | Added                     | Covered by the audit renderer above.                                                                                                                                                                                                                                                                                                                                                 |

No schema or route was removed.

## Behaviour changes in the docs

### Query (`query.md`, BREAKING)

- Every statement that is not a read asks for confirmation, a plain `INSERT` included.
- A schema or opaque statement, or a batch holding one, never runs on the editor's pool. It is registered as one migration (`generated_by: "query_editor"`, `source_action: "query_editor_sql"`) under the full governance stack and answered with `migration`. Resending the same SQL picks up the unapplied migration. `APPLY_LOCK_CONTENTION` on a schema change is now a `200` with the migration's id.
- Several reads and DML statements run as one transaction (`results`, `transaction`); the row limit and the timeout cover the whole batch.
- A `SELECT` calling a side-effect function (`pg_terminate_backend`, advisory locks, `pg_notify`, `dblink*`, ...) is a write.
- `stream` runs reads only (`400 STREAM_READ_ONLY`); `explain` with `analyze` refuses schema changes (`400 SCHEMA_CHANGE_NOT_EXPLAINABLE`).
- Pooled connections are reset with `DISCARD ALL`; a plain `SELECT` is wrapped in a `LIMIT` by parse, not prefix.

Console: none of this is built yet. [query-and-ai.md](./query-and-ai.md) Run, Confirmation and Explain are rewritten to it, and the "writes here bypass migrations" notice is dropped from the plan. The query editor will reuse the schema-change flow's offer (`offeredModes`) and result view for `migration`.

### Migrations (`migrations.md`)

- `affected_objects` names the objects raw SQL touches; a raw-SQL `CREATE`/`DROP EXTENSION` refreshes the stored extension capabilities and emits `connection_capabilities_changed`, as the extension routes do.
- Query-editor migrations always ask for confirmation before apply, whatever their risk.

Console: Phase 5 already refreshes capabilities on `connection_capabilities_changed` (D30). Nothing else to change.

### Audit (`audit.md`)

- `query.execute` is written before the statement runs; `query.outcome` with the same `attempt_id` after. An attempt with no outcome row means the worker stopped in between.

Console: done (see above). The row's expandable `meta` shows `attempt_id` as is.

### Connections (`connections.md`)

- `POST /test` answers a host that does not resolve or resolves to a private, loopback or link-local address with `200`, `success: false` and `error_code` `UNRESOLVABLE_HOST` or `BLOCKED_HOST`; `POST /` answers `422 CONNECTION_TEST_FAILED`. The message no longer names the resolved address.
- The re-onboard `409` is declared.

Console, done:

- `src/lib/features/connections/new/NewConnectionForm.svelte` shows `conn_url_unresolvable` or `conn_url_blocked` on the URL field for those codes, beside the failed result (which still blocks Save).
- `src/lib/features/connections/messages.ts`: `isBlockedHost(error)` is `CONNECTION_URL_REJECTED` only; `isReportable` reports every `5xx`. `TESTS_HOST` and the uncoded-`500` reading are removed (no compatibility shim, per CLAUDE.md).
- `src/lib/api/errors.ts`: `ApiError.body` keeps the raw error body.
- `src/lib/api/connections.ts`: `reonboardBaseline` returns `{ ok, connection }`, reading the `409` body through `zConnectionResponse`; any other `409` body stays an error.
- `src/lib/features/connections/settings/Reonboard.svelte` stores the returned connection and shows its `baseline_state.last_error`; the refetch is gone.
- The e2e mock (`e2e/mock-api/connection-handlers.ts`) answers `blocked` and `nowhere` hosts with the coded test results, and `e2e/new-connection.e2e.ts` covers both.
- [phase-3.md](./phase-3.md) D9, D18 and tasks 6, 9, 33 and 62 updated.

Stale in the doc: the "No 500-class code" section (and the 2026-11 notes under it) still says the SSRF `ValueError` escapes as an uncoded `500` on all five routes that test. Raised as question 76.

### Streams (`sse-pubsub-websocket.md`, `tables.md`, `ai.md`)

- Every stream's events are published schemas. Table stream events now carry `type`; `done` and `error` keep their old keys.

Console: done (`readSse`, above). The table stream's `done` is read by `type`, never by the legacy `done` key.

## Verification

`pnpm api:check`, `pnpm check`, `pnpm lint`, `pnpm knip`, `pnpm routes:check` and `pnpm test:unit` pass after the sync.
