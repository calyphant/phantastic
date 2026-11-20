# Questions for the backend

The state of every question raised while planning. The first 30 were answered by the backend engineer on 2026-11-19, and questions 15 to 17 on 2026-11-20; every answer is applied in the plan files.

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

## New questions (support, bb86c41)

18. **Finding recovery work.** There is no list of recovery cases and no read of an email change. How does a second superadmin find a change awaiting approval (`case_id`, `change_id`), and how does the case page learn that a held change was cancelled or applied? ([support.md](./support.md))
19. **Email link paths.** Which console URLs do the cancel and apply-now emails link to, and what is the token parameter called? The plan assumes `/account-recovery/cancel?token=` and `/account-recovery/apply?token=`. ([support.md](./support.md))
20. **A lost grant id.** There is no list of a staff member's own pending access requests. The console keeps `grant_id` in the URL; is a list or a read of one grant planned, or is filing a new request the intended recovery? ([support.md](./support.md))
