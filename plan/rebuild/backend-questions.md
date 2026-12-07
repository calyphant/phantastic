# Questions for the backend

The state of every question raised while planning. The first 30 were answered by the backend engineer on 2026-11-19, questions 15 to 20 on 2026-11-20, and question 32 on 2026-11-22; every answer is applied in the plan files.

## Shipped

- **1703d88**: composite-key bulk actions (`pks`, `pk_columns`), `rollback_to_allowed` and the `drift` block on the governance policy, `is_superadmin` on `GET /users/me`.
- **d667ac7**: restore session read and list (5), role and read-only checks on finding actions (6), pending invites with resend and revoke (7), member email and avatar (8), `GET /connections/summary` (9), admin finders for workspaces, connections and migrations (11), the `connection_lifecycle_changed`, `backup_progress`, `drill_progress`, `restore_session_progress` and `workspace_updated` socket events (12), workspace rename (13), derived onboarding with a Done route (14). It also added workspace slugs, subdomain lookup and a staff route to change a subdomain.

## Answered on 2026-11-20

15. **Query confirmation**: a `409 CONFIRMATION_REQUIRED` with the token in `detail`; single-use, 300 seconds, bound to user, connection and SQL. `error_code` is a separate `200` field. ([query-and-ai.md](./query-and-ai.md))
16. **Import `apply_mode`**: the shared `ApplyMode`; `manual` returns 422. ([import.md](./import.md))
17. **Expired imports**: no resume; the client tracks accepted rows and sends the rest to a new session. ([import.md](./import.md))

The three doc fixes are done.

## Declined

10. **Impersonation into a workspace**: intentionally not built. Entering a user's workspace without the members' permission is a privacy problem and a loophole attackers could use. Impersonation stays account-only. ([admin.md](./admin.md))

## Fixed

- **45a996d**: the import row cap is metered per table over one hour across sessions, and completing an expired import frees its slot. ([import.md](./import.md))
- **bb86c41**: impersonation is read-only (`403 IMPERSONATION_READ_ONLY` on every write). ([admin.md](./admin.md))

## Shipped on request (fbbcd47)

- **Workspace owner on admin detail**: `owner`, `owner_status`, `member_count` and `member_limit`, the `needs_owner` finder filter, transfer as the owner repair, and a guard against deleting a sole owner. Also `notified` on access requests and dead-slot-only freeing. ([admin.md](./admin.md), [support.md](./support.md))

## Answered on 2026-11-20 (support, 41ee80a)

18. **Finding recovery work**: `GET .../cases?awaiting_my_approval=true`, `email_change` on each case, and email-change list and read routes. ([support.md](./support.md))
19. **Email link paths**: `/account-recovery/email-change/cancel` and `/account-recovery/email-change/apply`, with `token`. ([support.md](./support.md))
20. **A lost grant id**: list and read of the caller's own access requests. ([support.md](./support.md))

Nothing is open.

## Shipped (0caa8b0)

- **Socket frames in the schema**: `WorkspaceServerMessage`, `WorkspaceEvent` and `WorkspaceClientFrame` are published under `components.schemas`, with the channel in the root `x-websocket` extension. The console generates them (the generator keeps orphan schemas for this) and parses frames with the generated zod schema. ([foundations.md](./foundations.md) F5)

## Answered on 2026-11-22 (e9284a2)

32. **Telling a stale role from a plain refusal**: every role refusal in every domain is now `403 INSUFFICIENT_ROLE`, with `required_role`, `current_role` and `allowed_roles` in `detail` (`InsufficientRoleErrorResponse`), and the workspace socket sends `member_role_changed` with `entity_id` and the new `role`. A role change revokes every workspace token issued before it (`401 "Workspace token has been revoked."`, recovered by the existing refresh), and every other `403` now carries a code from the closed `ForbiddenCode` enum. Applied in phase 0 task 27, `query-and-ai.md` (codes renamed) and `migrations.md` (force-apply refusal moved from 409 to 403). ([foundations.md](./foundations.md), F2)

## Answered on 2026-11-23 (2110385)

33. **The Archive and Pinned tabs, `X-Total-Count`/`X-Has-More`, and a retry key on workspace create** (asked as 32 to 35 in Phase 1): `GET /notifications` takes `deleted` (`exclude`, `include`, `only`), `pinned`, `sort` (`created_at`, `deleted_at`), `direction` and `pinned_first`, and the paging headers count with those filters. `include_deleted=true` meant `deleted=include`, live and archived rows together. `openapi.json` declares the paging headers, though the generator still types bodies only. `POST /teams/workspaces` takes an optional `Idempotency-Key`: the same key and name within 24 hours returns the first workspace, the same key with another name is `409 IDEMPOTENCY_KEY_REUSED`. Applied in phase-1.md (D8, tasks 24, 27, 44). ([account.md](./account.md), [workspace.md](./workspace.md))

## Answered on 2026-11-23 (b7811a9)

34. **API key scope** (asked in Phase 2): `scope` is a ceiling. Any member may create any scope; each use acts as the lower of the scope and the owner's live workspace role, and `INSUFFICIENT_ROLE` on creation means "not a member". `users.md` documents it under "API key scope". Applied in phase-2.md D3 and [workspace.md](./workspace.md).
35. **AI credit refusal status** (asked in Phase 2): a member below admin gets `403 INSUFFICIENT_ROLE`; a non-member, a missing and an inactive workspace get the same `404 not_found`. `openapi.json` declares both. Applied in phase-2.md D13.

## Answered on 2026-11-24 (29df9d3)

36. **Pinning a CA when verify-full fails on add**: `POST /connections/test` and `POST /connections` take `ca_bundle_pem` (owner only, with `verify-ca` or `verify-full` in the URL); create pins it in the same transaction, so nothing is saved first. Both probes also trust the workspace CA bundle. Applied in phase-3.md D4.
37. **The stored sslmode**: every `ConnectionResponse` carries `ssl_mode`, read from the stored URL; `null` is Unknown. Applied in phase-3.md D5.
38. **The keep-alive entitlement**: `limits.can_keep_alive` is the 30th plan limit, checked on the workspace's plan (not the user's), and the sweep stops pinging a workspace that downgrades. Applied in phase-3.md D8.

The same change made every connection refusal a typed `ConnectionErrorResponse` with a closed `code` enum, applied in phase-3.md D2 and D18.

## Answered on 2026-11-26 (bb9a2e7, 5b2b195)

39. **Typed tables refusals** (Phase 4): every row-route refusal now has a closed `code` and a declared schema (`ValueRefusalResponse`, `RowRefusalResponse`, `RowLockedResponse`, `StaleRowResponse`, `ForeignKeyViolationResponse`, with `ConstraintViolationResponse` and the coded `403`s). Applied in phase-4.md D10.
40. **Lock claim conflicts** (Phase 4): a conflict is always `409 ROW_LOCKED` with `holder` and `ttl`; a `200` claim always holds the lock. Applied in D11.
41. **The canonical lock key** (Phase 4): the rules are specified in full, and `rows/query` returns `lock_keys` with `include_lock_keys`, so the console never rebuilds one. Applied in D7.
42. **A row-change event** (Phase 4): `table_rows_changed` (connection, schema, table; no values) after committed table-editor writes and import chunks, collapsed per table in 250 ms. Applied in D13.
43. **Undo without a version check** (Phase 4): the server undo routes are removed; an undo is the same update sent back with `row_version` set to the values the first update wrote, so a later change by someone else is refused with `STALE_ROW`. Applied in D15.
44. **`display_column_cleared`** (Phase 4): a column name or `null`, as tables.md says; the schema now agrees. Applied in D21.
45. **Exports for guests, and truncation on a native download** (Phase 4): guests get `403 INSUFFICIENT_ROLE`; exports take `offset` and are planned in windows from `total` and `export_max_rows`; `HEAD` is `405` and `GET .../pk` carries no cap. tables.md also asks guest sessions to block printing. Applied in D22 and D27.

The same change gated every write on `capabilities.access` (`can_write`, `can_ddl`, `403 ACCESS_UNVERIFIED`, `MISSING_GRANT`, `RLS_VIOLATION`), applied in e998039 and in connections.md, schema.md and foundations.md F2, and reported drift-scan health (`last_attempt_at`, `last_error`, `consecutive_failures`, `drift_scan_failing`), applied in migrations.md.

## Answered on 2026-11-30 (c34a0da)

Raised by Phase 5 and answered by the contract sync of c34a0da, which also typed the migration apply `409`s and split the restore lock outage into its own `503` (mapped in [contract-sync-c34a0da.md](./contract-sync-c34a0da.md)).

46. **Where a schema change's confirmation token comes from** (Phase 5): only in the `CONFIRMATION_CHALLENGE` warning, with `expires_in_seconds` (600). `SqlPreviewResponse` no longer has a top-level `confirm_token` (it was always `null`). The request answers `200` with `status: "blocked"` and `CONFIRMATION_REQUIRED`; a refused token answers `CONFIRMATION_INVALID` with a fresh challenge; `CONFIRMATION_UNAVAILABLE` carries none. Extensions use the same three calls. Applied in [phase-5.md](./phase-5.md) D10 and in the flow's machine.
47. **Confirm tokens in query strings** (Phase 5): `DELETE /tables/{table_name}` and `DELETE /indexes/{index_name}` take every option in an optional body (`DropTableBody`, `DropIndexBody`); any option in the query string is refused with `400 OPTIONS_MOVED_TO_BODY` before anything runs. Applied in D11.
48. **Sequence numbers past 2^53** (Phase 5): `start`, `increment`, `min_value` and `max_value` are digit strings wherever a sequence is returned; create and alter take an integer or a digit string. Applied in D25.
49. **Typed schema refusals** (Phase 5): every schema write route declares `SchemaRefusalResponse` on `400` and `409` (`MIGRATION_REGISTRATION_REQUIRED`, `DIRECT_APPLY_NOT_ALLOWED`, `GRANTEE_ROLE_NOT_FOUND`, `BODY_PATH_MISMATCH`, `OPTIONS_MOVED_TO_BODY`, `HTTP_ERROR`). `STALE_SCHEMA` and the confirmation codes were never HTTP errors: they are `200` answers whose `code` is now a closed enum. Applied in D13.
50. **The `max_tables` limit** (Phase 5): removed. It read a key no plan defined, and only the visual route enforced it. Applied in D22.
51. **The schema diff job's result** (Phase 5): every diff job completes with a `DiffResult`, as the synchronous route does, and all four diff routes share a limit of 5 a minute. Applied in D28.
52. **Partitioned tables** (Phase 5): `kind` stays `table`; `is_partitioned` marks the parent and `partition_of` (`{schema, name}`) a partition, on the list and the detail. Views and materialized views had been reported as `table` by a bug, now fixed. Applied in D3.

## Answered on 2026-11-30 (bd61585)

Raised by Phase 5 and answered by the contract sync of bd61585, which also added the roles, types and trigger-function reads and the trigger writes (mapped in [contract-sync-bd61585.md](./contract-sync-bd61585.md)).

53. **Extension enable and remove access** (Phase 5): the schema editor's role check runs first, dry runs included (`403 INSUFFICIENT_ROLE`, `API_KEY_SCOPE_INSUFFICIENT`). A dry run sends nothing to the database, so it needs no verified access; only `now` and `background` check the connection (`READ_ONLY_CONNECTION`, `ACCESS_UNVERIFIED` as `blocked` answers). `requires_superuser` is advisory; `capabilities.privileges.can_manage_extensions` predicts the outcome, and a refused install answers `blocked` `INSUFFICIENT_PRIVILEGES` with the migration kept. Applied in [phase-5.md](./phase-5.md) D12 and D30.
54. **The direction of the diff SQL** (Phase 5): `result.sql` changes the source. On every compare route this connection is the source, so the SQL is what "Save as migration" registers. The SQL and backup jobs produced the reverse and were fixed. Applied in D28 and D29.
55. **The two `concurrently` flags** (Phase 5): the top-level `CreateIndexBody.concurrently` is the only one read; `index.concurrently: true` with `concurrently: false` is `422`. Applied in D17.
56. **`schema_name` on `schema_changed`** (Phase 5): set on editor frames, `null` on migration frames, whose objects carry their schemas. Applied in D31.
57. **A route that lists roles** (Phase 5): `GET /schema/{id}/roles` (`RoleInfo`). Applied in D20.
58. **Revoking `MAINTAIN`** (Phase 5): in both privilege enums; `400 PRIVILEGE_NOT_SUPPORTED` below PostgreSQL 17. Applied in D20.
59. **`next_actions` codes** (Phase 5): the closed enum `SchemaChangeNextActionCode` (17 codes); none names an apply mode. Applied in D36 and in `offeredModes`.
60. **Which governance policy applies to a schema change** (Phase 5): the connection's, else the workspace's; read it with no `environment_id`. Applied in D36.
61. **Policy routes forced to review** (Phase 5): only a `null` mode is filled. An explicit `now` or `background` is held for review when the risk level is in the policy's list, a policy or RLS change is `security_sensitive`, or a conflict is at `review_required` or `hard_block`. Applied in D36 and in `offeredModes`.
62. **`CONFIRMATION_UNAVAILABLE` retry** (Phase 5): no `Retry-After` and no suggested wait; the token store is down, and `next_actions` holds `retry_later`. Applied in D10.
63. **Extension-owned tables** (Phase 5): structural writes are refused with `409 EXTENSION_OWNED_OBJECT`; grants, RLS, policies and comments stay allowed. Applied in D8.
64. **Domain and composite types** (Phase 5): `GET /schema/{id}/types` lists enums, domains and composite types; domains and composites have no write routes yet. Applied in D26.
65. **Trigger writes** (Phase 5): create, alter (enable state, rename) and drop routes, and `GET /trigger-functions` for the picker. Applied in D34.
66. **A negative `row_count_estimate`** (Phase 5): never negative; `null` when PostgreSQL has no estimate. Applied in D3.
67. **Upload size for `diff-against-calyph`** (Phase 5): 64 MiB, read as a stream; `413` past it, with no `code`. Applied in D28.
68. **Sequence `data_type`** (Phase 5): the enum `SequenceDataType` (`smallint`, `integer`, `bigint`); aliases are accepted and stored as the full name. Applied in D25.
69. **Foreign key path and body names** (Phase 5): both routes refuse a mismatch with `400 BODY_PATH_MISMATCH`. Applied in D19.
70. **Constraint examples** (Phase 5): schema-editor.md now uses the `ConstraintInfo` names.
71. **`projection_confidence`** (Phase 5): schema-editor.md now says `complete`, `partial`, `unsupported`.
72. **The `COLUMN_TYPES` path** (Phase 5): schema-editor.md now names `src/lib/domain/schema/column-types.ts`.
73. **The table export `kind`** (Phase 5): `table`, `view` or `materialized_view`; a view now exports its definition instead of `CREATE TABLE`. Applied in D24.

## Answered on 2026-12-01 (c79dc60)

The full map of this sync is in [contract-sync-c79dc60.md](./contract-sync-c79dc60.md).

31. **SSE event schemas**: `QueryStreamEvent`, `TableStreamEvent` and `AiStreamEvent` are published, each referenced from its route's `text/event-stream` `x-sse-item-schema`, and table stream events now carry `type`. `readSse(response, stream)` checks every event against its union. Applied in [foundations.md](./foundations.md) F6 and [query-and-ai.md](./query-and-ai.md).
32. **A blocked host on the connection test**: `POST /test` answers `200` with `success: false` and `error_code` `UNRESOLVABLE_HOST` or `BLOCKED_HOST`; `POST /` answers `422 CONNECTION_TEST_FAILED`. The console reads the codes and reports every `500`. Applied in [phase-3.md](./phase-3.md) D18.
33. **The re-onboard `409`**: declared, with `ConnectionResponse` as its body. The console reads it. Applied in phase-3.md D9.

## Answered on 2026-12-05 (10f6b0c)

74. **The `413` on `diff-against-calyph`**: `openapi.json` now declares it.
75. **`404` on the new schema routes**: `openapi.json` now declares it on `GET /roles`, `GET /types`, `GET /trigger-functions` and the three trigger writes.
76. **The full `GET /column-types` answer**: schema-editor.md now lists `smart_defaults` for every type (numbers, `boolean`, `date`, `time`/`timetz`, `timestamp`/`timestamptz`, `uuid`, `jsonb`; every other type returns `[]`). `COLUMN_TYPES` holds them, and `column-types.spec.ts` checks each type's values. Applied in phase-5.md D15.

## Answered on 2026-12-07 (7513597)

76. **"No 500-class code" in connections.md**: the test these routes run now catches a blocked or unresolvable host too, so none of them answers an uncoded `500`. `refresh` stays `200` with `status: "unreachable"`; `ssl-mode` is `422 SSL_MODE_SWITCH_REFUSED` and `ca-bundle` is `422 CA_BUNDLE_REJECTED`, each with the fixed reason in `message`. The console already read all three. The e2e mock now answers them this way, and `connection-settings.e2e.ts` drives a stored host that became blocked through all three. ([phase-3.md](./phase-3.md) D18)
77. **schema-intelligence.md's status-only paragraphs**: every route now lists its codes, and `openapi.json` declares `SCHEMA_NAME_INVALID` on the `diff-against-calyph` `422`. Compare words `SCHEMA_NAME_INVALID`, and Save as migration shows the server's reason for `SCHEMA_REQUEST_INVALID` instead of "Something went wrong". The coded `413 BACKUP_FILE_TOO_LARGE` lands on Compare's existing too-large notice; the schema export's `502 EXPORT_METADATA_UNAVAILABLE` on its existing "try again" notice.

## Open (raised 2026-12-07, after 7513597)

78. **Where refresh stores its reason**: connections.md's new table says `POST /{connection_id}/refresh` answers a blocked or unresolvable host with "`status: "unreachable"` and the reason in the stored last error", but `ConnectionResponse` has no last-error field (only `baseline_state.last_error`, which is about the baseline). Asked: name the field and add it to `ConnectionResponse`, or drop the phrase from the doc. Until then Refresh says only "The database could not be reached."

## Open (raised 2026-12-07, Phase 6 migrations)

Raised while slicing [phase-6.md](./phase-6.md); each decision there says what the console does until the answer comes.

79. **The confirmation token on a migration apply**: apply, apply all, rollback, rollback-to, rewind apply and promotion apply take `confirm_token`, but `MigrationApplyBlockedDetail.warnings` has no `ConfirmationChallengeWarning` and migrations.md never says how the token is issued. Is it only on a `200` `SchemaChangeResult`'s `CONFIRMATION_CHALLENGE` warning? (D11)
80. **Share-link guests on migrations reads**: the authorization matrix says Blocked for every group; approval status, the approval list, comments, windows, events and the governance policy say guests with workspace access are allowed; the timeline and detail say neither. Which is it? (D2)
81. **Statements for split**: `split` and `resolve` with `split_groups` take statement indexes, but no route returns a migration's statements with the indexes the server's parser uses. Can the migration, or a preview route, return them? (D17)
82. **Who may activate a branch**: the route says admin; the policy has `active_series_switch_allowed_roles`. Which gate applies, and can the list lower the floor below admin? (D3)
83. **`next_actions` on the apply `409`**: `MigrationApplyBlockedDetail.next_actions` is `array[object]` with no item schema, while the docs show strings such as `rollback_head_first`. Type it like `SchemaChangeNextActionView`. (D10)
84. **Documented codes missing from the declared enums**: `PROMOTION_DRIFT_STALE` and the other promotion codes on `MigrationGovernanceErrorResponse`; `REWIND_PLAN_BLOCKED` on `MigrationErrorResponse`; `PROMOTION_ENVIRONMENT_CONFLICT`, `PROMOTION_ENVIRONMENT_NOT_FOUND`, `PROMOTION_BUNDLE_INVALID`, `PROMOTION_BUNDLE_NOT_FOUND`, `PROMOTION_IMPORT_INVALID`, `ROLLED_BACK_HISTORY_IMMUTABLE`, `UNSUPPORTED_GENERATED_BY` and `MIGRATION_SAFETY_CHECKS_REQUIRED`; and the series delete codes, which arrive on the governance envelope whose enum lacks them. (D31)
85. **`async_apply`**: declared as a query parameter and as a body field on apply and apply all. Which one is read, and do the governance gates answer before the `202`? (D13)
86. **The environment of a promotion run**: the run does not keep the environment chosen at start, and import takes `target_environment_id`. Should the run carry it? (D27)
87. **`reversibility` on the rewind plan**: a free string in `RewindPlanResponse`; the doc lists `reversible`, `snapshot_required` and `noop`. Make it an enum. (D29)
88. **The two migrations docs disagree**: the guide says approvals are not broadcast (sections 0 and 7.1) while its section 10 and the socket doc list them; it calls the outbox controls worker-only and the outbox list the notification bell, while the routes describe an admin delivery dashboard; it says the requester cancels an approval, while the route is admin only. (D9, D19, D30)
89. **A partly applied `failed` migration**: the guide offers "Rollback if partial", but rollback answers `400` for a migration that is not applied, and an apply runs in one transaction. Is there any partly applied state? (D6)
