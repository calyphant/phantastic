# Questions for the backend

The state of every question raised while planning. The first 30 were answered by the backend engineer on 2026-11-19; their answers are applied in the plan files. What is left is below: decisions waiting on us, requests for new backend work, and new questions.

## Decisions waiting on us

The backend has designed or proposed these and is waiting for a go-ahead.

1. **Composite-key bulk actions** (`pks: [{col: value, ...}]` on bulk update and bulk delete). Recommendation: yes. Plan: [spreadsheet.md](./spreadsheet.md).
2. **Forward-only history**: a policy field such as `rollback_to_allowed`, checked by `rollback-to`. Recommendation: yes, with that name. Plan: [migrations.md](./migrations.md).
3. **Durable drift field**: `drift_detected` with the scan time on the governance-policy read. Recommendation: yes. Plan: [migrations.md](./migrations.md).
4. **`is_superadmin` on `GET /users/me`**: the claim is in the token, which the server can read today. Recommendation: not needed; the server reads the claim. Plan: [admin.md](./admin.md).

## Requests for new backend work

Confirmed gaps. The console works without them, with the interim behaviour in each plan.

5. **Read and list restore sessions**: `GET /backups/restore-sessions/{id}` and open sessions per connection, so a restore survives a reload. ([backups.md](./backups.md))
6. **Role and read-only checks on monitoring finding actions**: today any workspace member can run them. ([monitoring.md](./monitoring.md))
7. **Pending invites**: list, resend and revoke. ([workspace.md](./workspace.md))
8. **Member email and avatar** in the member list. ([workspace.md](./workspace.md))
9. **Workspace-level summary** of pending approvals, failed backups and connections needing attention, for the board. ([workspace.md](./workspace.md))
10. **Impersonation into a workspace**: let the impersonation route take a `workspace_id`. ([admin.md](./admin.md))
11. **Admin list and search** for workspaces, connections and migrations. ([admin.md](./admin.md))
12. **Socket events** for connection lifecycle changes and for backup and drill progress. ([connections.md](./connections.md), [backups.md](./backups.md))
13. **Workspace rename** route, if renaming is intended. ([workspace.md](./workspace.md))
14. **Something that sets onboarding**, or remove the `onboarded` fields. ([account.md](./account.md))

## New questions

15. **How a query write asks for confirmation.** `ExecuteRequest` takes `confirm_token`, and `ExecuteResponse` has `error_code` but no token field. When DDL or an unqualified write needs confirmation, which `error_code` comes back, and where is the token? ([query-and-ai.md](./query-and-ai.md))
16. **`apply_mode` on import schema routes.** `tables.md` lists `now`, `pending` and `manual` for `import/schema/create-table` and `add-missing-columns`; `openapi.json` uses the shared `ApplyMode` (`now`, `pending`, `review_required`, `background`, `queued`). Which is right, and what is `manual`? ([import.md](./import.md))
17. **Resuming an import after the session expires.** Does the plan's row meter count rows from the expired session, and should `chunk_index` restart at 0 in the new session? ([import.md](./import.md))

## Doc fixes

- `schema-editor.md`: the request-field table lists four `apply_mode` values; add `queued` and describe each mode.
- `query.md`: the tier table still says Builder and Scale; describe the write rules and the confirm token on `execute`.
- `tables.md`: the import schema routes' `apply_mode` values (question 16).
