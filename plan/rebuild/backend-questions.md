# Questions for the backend

Every open question from the rebuild plans, in one place. Each plan file keeps its own copy with the interim behaviour the console uses until the answer arrives; when an answer comes, update both.

## Schema and the schema-change flow

1. **What each `apply_mode` does.** The request field lists `now`, `pending`, `review_required`, `background` and `null`, but no doc says what each does or which is the default for `null`. How does the console learn which modes are allowed for a given change (for example when governance requires review for risky changes, or when only `background` suits a concurrent index build)? Is there a field on the preview response, or should the console read `review_required_risk_levels` from the governance policy?
2. **After `MIGRATION_REGISTRATION_REQUIRED`.** When this comes back, is resubmitting with `apply_mode: "pending"` the right next step, or does `next_actions` say what to do?
3. **Snapshot and auto-migrate.** If schema changes already create pending migrations through `apply_mode`, what does `POST /schema/{id}/auto-migrate` add: is it only for changes applied with `now`, which otherwise leave no migration? Should the console offer it at all?
4. **Retries without an idempotency key.** Schema-change request bodies take no idempotency key. If a submit times out and the user retries, can the same change be registered twice? How should the console guard against that?

## Tables

5. **Bulk actions on composite keys.** `rows/bulk-update` and `rows/bulk-delete` take a single `pk_column`. You offered to design a composite form (`pks: [{col: value, ...}]`, mirroring the body `pk`). Please go ahead: composite keys are common in join tables, and until then the console hides bulk actions on them.

## Migrations

6. **Forward `migration_apply_started` to the socket.** It is raised internally but not forwarded. With it, other viewers' Apply buttons disable the moment someone starts; without it they only learn on load, window focus or reconnect.
7. **Forward-only history.** No field says a connection's history must only move forward, and `rollback-to` has no policy gate beyond the admin role. If some connections must never have history rewritten, can a policy gate or field be added?
8. **Drift that survives a reload.** Can the connection or governance-policy read carry a `drift_detected` field with the scan time? And what does `POST /migrations/{id}/drift/adopt` record: an event the console can use to tell adopted drift from new drift?
9. **Order across branches.** With all branches shown, how is `GET /migrations/{connection_id}` ordered: grouped by series in lineage order, or interleaved by `order_index` across series?
10. **Display status values.** The row's `status` is "derived status with schema-change overrides (for example `needs-review`)". What is the full set of values?

## Connections

11. **Baseline progress on the socket.** Is there a socket event when a connection's `lifecycle_state` changes (for example `baseline_required` to `ready`)? The `connection_baseline_*` notifications are per user and not a socket event.

## Query and AI

12. **What the query editor may run.** `POST /query/{id}/execute` does not say whether it accepts writes and DDL (`INSERT`, `UPDATE`, `ALTER`, `DROP`) or only reads, or which roles may run them. If writes are allowed, they bypass migrations, governance and the read-only role check the schema editor applies. Which statements are allowed, for whom, and does a read-only connection refuse them?
13. **Stream limits.** `POST /query/{id}/stream` streams "all rows". Is there a plan cap on streamed rows or bytes, and how is it reported?

## Backups

14. **Reading a restore session.** The doc says to persist the session id because nothing lists sessions, but there is also no route to read one. After a reload, a closed tab or a second admin opening the page, how does the console learn a session's state and any pending decision? Can `GET /backups/restore-sessions/{id}` and a list of open sessions per connection be added?
15. **Backup and drill progress on the socket.** Is there a socket event when a backup or a drill changes state?

## Monitoring

16. **Who may run finding actions.** `POST /monitoring/{id}/findings/{metric}/actions/execute` is gated by plan. Is it also limited to a workspace role (editor, admin), and does it respect the read-only connection check?

## Account

17. **Where API keys are created.** `POST /users/me/api-keys` creates a key "in the current workspace context". With an account-scoped token (no workspace), is the key account-wide, or is the request refused?
18. **Live notification updates.** Is there a socket event when a new in-app notification is created for the user? The workspace socket covers one workspace, and account-level notifications (security, invites) have no channel while the user is on account pages.
19. **Onboarding.** `GET /users/me` returns `onboarded`, `onboarding_started_at` and `onboarding_completed_at`, but no route sets them. What marks onboarding started and completed, and what should the console show meanwhile?

## Workspace

20. **Workspace-level summaries.** Pending approvals and backup state are only readable per connection, so a workspace board needs one call per connection per card. Could there be a workspace-level summary (pending approvals, failed backups, connections needing attention)?
21. **Member details.** `WorkspaceMemberItem` has `user_id`, `name`, `role` and `joined_at`, but no email or avatar. Can the roster include them?
22. **Pending invites.** There is no route to list, resend or revoke invitations, so a mistaken invite stays valid for 7 days and nobody can see who was invited. Can those routes be added?
23. **Renaming a workspace.** No route changes a workspace's name. Is renaming intended?

## Billing

24. **Paying for an upgrade.** An upgrade only records `pending_plan_code` and takes effect "after the next successful payment". Is the next renewal charged at the new plan's full price, is there proration, and can a user upgrade immediately with a payment now?
25. **Saving a card.** `POST /billing/payment-instruments` accepts only provider references, while checkout takes raw card details. Is there a provider tokenization step the console should run to save a card, and can checkout charge a saved instrument?
26. **The 3D Secure return.** After 3D Secure the provider redirects to `redirect_url`. Which query parameters does it add (for example `tx_ref`, `status`), and should the return page look the attempt up by `purchase_intent_id` (which the console would put in `redirect_url` itself) or by `tx_ref`?
27. **Plan names.** `billing.md` uses `explorer`, `team`, `business`, `enterprise`; `query.md` and the monitoring docs mention Explorer, Builder, Scale, Enterprise. Which names are current, and is the catalogue's display name the one to show?

## Admin

28. **Knowing who is staff.** `GET /users/me` has no `is_superadmin` field. How should the console learn that the signed-in user is a superadmin?
29. **Impersonating inside a workspace.** The impersonation route returns an access token only, with no refresh token. Is it account-scoped, and how does staff see the user's workspace pages: can it be exchanged for a workspace token, or should the route take a `workspace_id`?
30. **Finding workspaces, connections and migrations.** There are detail routes by id but no list or search. How does staff find a workspace by name or owner, or a stuck connection, without its id?

## Doc fixes (no answer needed, just corrections)

- `tables.md`: state the 1 MiB request body limit, the 413 body shape (`{"detail": "Payload Too Large. ..."}`, not the standard envelope), and the row caps (bulk update 500, bulk delete 1000, import chunk 5000).
- `sse-pubsub-websocket.md`: add the payloads of `migration_applied`, `migration_failed`, `migration_rolled_back`, `schema_changed`, `table_schema_epoch_changed`, `policy_metadata_refresh_required`, `connection_capabilities_changed`, governance events and `ui_toast`, or cross-reference the migrations guide's section 10.
- `migrations-frontend-guide.md`: the export path in section 11 and the actions table should be `GET /migrations/{connection_id}/{migration_id}/export`; governance events are named in `event`, with `governance_event` being the value of `type`.
- `migrations.md`: remove the changelog line saying overnight apply windows are rejected; remove the instruction to poll `apply-status` every 2 to 5 seconds (or replace it once `migration_apply_started` is forwarded).
