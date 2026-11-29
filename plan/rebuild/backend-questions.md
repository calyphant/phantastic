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

## Open

31. **SSE event schemas**: the stream events of `POST /query/{id}/stream`, the table stream and export, and the AI streams (`meta`, `chunk`, `done`, `error` and their fields) are described only in prose. Publishing them as schemas, like the socket frames, would let the console generate and parse them instead of narrowing `unknown` by hand in each area. Until then, the SSE reader yields `data: unknown`. ([foundations.md](./foundations.md) F6)
32. **A blocked host on the connection test** (raised in the PR #52 review): an invalid or SSRF-blocked host on `POST /connections/test` and `POST /connections` escapes as an uncoded `500` (`connections.md`, "No 500-class code"), and `openapi.json` declares no `500` on either route. `CONNECTION_URL_REJECTED` is already in the code enum: sending it as a `400` there would let the console stop reading an uncoded `500` from the routes that run the test as the user's host. Until then the console maps the uncoded `500` to the URL field on those five routes only and reports a `500` anywhere else. ([connections.md](./connections.md))
33. **The re-onboard `409`** (raised in the PR #52 review): `connections.md` says `POST /{connection_id}/baseline/reonboard` answers `409` with the connection when the fresh baseline fails, but `openapi.json` declares 200, 400, 401, 403, 404, 422 and 429 for it. The console never reads that body; it fetches the connection again and shows `baseline_state.last_error`. Please declare the `409` and its body. ([connections.md](./connections.md))
34. **Where a schema change's confirmation token comes from** (Phase 5): the `CONFIRMATION_CHALLENGE` warning, the top-level `SqlPreviewResponse.confirm_token` (schema-editor.md's examples use only this one), or both? Is the warning always there when `requires_confirmation` is true, on the extensions routes too, where extensions.md says to call again with `confirmed: true` and names no token? Meanwhile the console reads the warning, else the top-level token for 15 minutes ([phase-5.md](./phase-5.md) D10).
35. **Confirm tokens in query strings** (Phase 5): `DELETE /schema/{id}/indexes/{index_name}` and `DELETE /schema/{id}/tables/{table_name}` take `confirm_token` as a query parameter, where proxies and access logs keep it. Can they take the flow fields in a body like the other drops? Meanwhile the token goes in the fetch URL only and is never logged (D11).
36. **Sequence numbers past 2^53** (Phase 5): `start`, `increment`, `min_value` and `max_value` are JSON integers, and a `bigint` sequence's bounds pass 2^53, so a browser reads them rounded. Can they be strings, as `bigint` row values are? Meanwhile they are shown as not exact and never sent back (D25).
37. **Typed schema refusals** (Phase 5): the schema routes declare no `409` and no `400` body. `STALE_SCHEMA`, `MIGRATION_REGISTRATION_REQUIRED`, `ENTITLEMENT_EXCEEDED`, an expired token, a grantee that does not exist and a body that does not match its path are only in the doc. Can they get a closed `code` and a declared schema, as the tables routes did (39)? Meanwhile `schemaRefusal` reads status and `code` (D13).
38. **The `max_tables` limit** (Phase 5): is it per connection, per schema or per workspace, and where is the usage read, so the console can say "3 of 20" before someone builds a table? Meanwhile nothing is checked before opening, and the `403` shows the plan limit prompt (D22).
39. **The schema diff job's result** (Phase 5): `POST /schema/diff`'s job `result` is `DiffResult` or a bare `SchemaChangeView[]`. When is it each? With `DiffResult` always, the connection compare could use the job and its bounded poll. Meanwhile the synchronous `POST /schema/{id}/diff` is used (D28).
40. **Partitioned tables** (Phase 5): the list, detail and access-matrix kinds are `table`, `view` and `materialized_view`. How do a partitioned table and its partitions appear? schema-intelligence.md's table export still names `partitioned_table`. Meanwhile they are shown as the server labels them (D3).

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
