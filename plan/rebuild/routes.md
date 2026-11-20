# Route ledger

Every operation in `openapi.json` and where it lands in the console. One row per operation. The plan is complete when no row is `Undecided`. `pnpm routes:check` fails when an operation is missing from this file, listed twice, or no longer exists in the schema.

Paths are shown without the `/api/v1` prefix. Edit the Used in, Surface and Note cells by hand; keep the first cell as it is, because the check matches on it. `pnpm routes:check` also prints the count per surface and the list of undecided rows.

## Surfaces

| Surface     | Meaning                                                                 |
| ----------- | ----------------------------------------------------------------------- |
| Page        | Its own URL, or the main body of one.                                   |
| Tab         | A view inside a page, same footprint.                                   |
| Panel       | Slide-in panel docked to the side; the page stays usable.               |
| Dialog      | Blocking modal: confirmations and short critical input.                 |
| Popover     | Anchored menu or dropdown.                                              |
| Card        | Self-contained block on a page or the board.                            |
| Banner      | Persistent strip for a state the user must know about.                  |
| Toast       | Short non-blocking result.                                              |
| Shell       | Sidebar rail or top bar, present on every page in scope.                |
| Background  | Called without a visible trigger (timers, option lists, access checks). |
| Server-only | Called from server code, never from the browser.                        |
| Not used    | Deliberately not called by the console.                                 |
| Undecided   | Needs a decision or a doc read.                                         |

On phones, a Panel or Popover becomes a bottom sheet. Tooltips and context menus carry no routes of their own; they trigger actions listed here.

## Scopes and places

- `/login`, `/register` and the other public pages need no token.
- `/workspaces`, `/notifications`, `/account/*`: account token.
- `/w/[workspaceId]/*`: workspace token. The board is `/w/[workspaceId]`.
- `/w/[workspaceId]/c/[connectionId]/*`: inside one connection. The sidebar rail swaps to the connection's sections, with a way back to the workspace.
- `/admin/*`: superadmin.
- "Shell" names a piece of the frame: account menu, workspace switcher, connection switcher, schema picker, branch switcher, bell, plan badge.
- "AI panel" is one slide-in panel available on every connection page. It knows which page opened it.
- "schema-change flow" is one state machine used by every route that returns `SqlPreviewResponse`: form, SQL preview with risk, confirm with token, result.

## Plans by area

Start with [foundations.md](./foundations.md) (the shared pieces every page uses) and [pages.md](./pages.md) (every page, its guard and data, and the build order).

Every open question for the backend is collected in [backend-questions.md](./backend-questions.md).

How the routes of one area behave together, beyond where each one sits:

- [spreadsheet.md](./spreadsheet.md): the table grid, row editing, field editors and grid states.
- [import.md](./import.md): the import wizard: parsing in the browser, mapping, schema changes, byte-sized chunked upload and its failures.
- [schema.md](./schema.md): schema list, diagram and access, table structure tabs, types, sequences, compare, and the schema-change flow every structural edit uses.
- [migrations.md](./migrations.md): timeline, apply and revert flows, conflicts, branches, governance, promotion.
- [account.md](./account.md): sign-in pages, session rules, profile, security, preferences, API keys, notifications.
- [workspace.md](./workspace.md): workspace picker and entry, the board, members, invites, share links, settings, audit.
- [billing.md](./billing.md): plans, checkout, subscription changes, plan limits, invoices, AI credits, workspace slots.
- [admin.md](./admin.md): the staff console and impersonation.
- [support.md](./support.md): owner-approved support sessions, the workspace's control over them, and account recovery.
- [connections.md](./connections.md): adding a connection, TLS answers, baseline, status, keep-alive, settings.
- [query-and-ai.md](./query-and-ai.md): the SQL editor, streaming and cancel, explain, charts, history, and the AI panel.
- [backups.md](./backups.md): backup jobs, health and drills, the restore wizard, own-bucket storage.
- [monitoring.md](./monitoring.md): the health report, metric tabs, restricted answers, recommendations and finding actions.
- [extensions.md](./extensions.md): the catalogue and enabling or removing through the schema-change flow.

## Tables and Schema

Two sections inside a connection. Both start from a list of what is in a schema, but they answer different questions and read different backend lists, so neither is reached through the other.

**Tables** is for the data.

- `/tables` lists the tables of the chosen schema from `GET /tables/{id}`: type, on-disk size, row estimate, column count. A schema dropdown sits at the top (workspace default schema, else `public`). "New table" opens the create-table panel.
- `/tables/[schema]/[table]` is the spreadsheet view: paged rows, filter and sort, inline edit, a row panel for new and full-row edits, bulk update and delete, undo, presence locks, export. A Structure panel shows the table's structure beside the grid, and "Open in Schema" goes to the full page. Editing, field editors and grid states are in [spreadsheet.md](./spreadsheet.md).
- `/tables/import` is the import wizard.

**Schema** is for the structure.

- `/schema/[schema]` lists the blueprint from `GET /schema/{id}/tables`: tables, views, materialized views and partitioned tables, with comments, pending changes and the projection banner. It has a list view, a diagram view and an Access tab.
- `/schema/[schema]/[table]` is one object's structure. Tabs: Columns, Indexes, Constraints (primary key, unique, check), Relationships (outgoing and incoming foreign keys), Security (RLS, policies, grants, masked columns), Definition (DDL, live against projected). A "Browse data" link goes to the same table in Tables. The same tabs open in the Structure panel beside the spreadsheet.
- `/schema/[schema]/types` and `/sequences` hold enums and sequences.
- `/schema/extensions` and `/schema/compare` are database-wide.

The two lists are not interchangeable: the Tables list leaves out materialized views and carries size and column count; the Schema list includes every relation kind and the migration context, and is kept light so it loads fast.

## Routes used in more than one place

A route can feed several pages, and a component can sit on several pages. The rule that keeps this safe: each route has one owner, a query or mutation in `src/lib/features/<area>`, and every page or component reads through that owner. The data is held once (TanStack Query, scope in the key), so two places showing the same thing never disagree.

In the tables, "Used in" lists every place, separated by `;`. The first entry is the primary one. Surface describes the primary use. Shared components are named instead of listing each page they sit on:

| Shared component     | Sits on                                                                        | Routes behind it                                                                                           |
| -------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------- |
| Workspace switcher   | Shell, `/workspaces`                                                           | `GET /teams/workspaces`, `POST /auth/refresh`                                                              |
| Connection switcher  | Shell inside a connection                                                      | `GET /connections`                                                                                         |
| Connection card      | board, `/w/[workspaceId]/connections`                                          | `GET /connections`, `POST /connections/{id}/ping`                                                          |
| Schema dropdown      | Tables, Schema, Query                                                          | `GET /schema/{id}/schemas`, workspace default schema                                                       |
| Create-table panel   | Tables list, Schema list                                                       | `POST /schema/{id}/tables`                                                                                 |
| Branch switcher      | every migrations page, Schema section                                          | `GET /migrations/{id}/series`                                                                              |
| Bell                 | Shell, every signed-in page                                                    | `GET /notifications/unread-count`, `GET /notifications`, row actions                                       |
| AI panel             | every connection page                                                          | `/ai/*`, `POST /query/{id}/explain-ai`                                                                     |
| Schema-change flow   | Schema section, extensions, table import, AI schema change, monitoring actions | every route returning `SqlPreviewResponse`                                                                 |
| Confirm-token dialog | apply, rollback, restore, destructive schema changes                           | the mutation it wraps                                                                                      |
| Access module        | every gated control                                                            | `GET /billing/limits/{id}`, role from `GET /teams/workspaces`, `capabilities` from `GET /connections/{id}` |
| Apply-lease banner   | every migrations page, Schema section                                          | `GET /migrations/{id}/apply-status`                                                                        |
| Job poller           | backups, restore, schema diff jobs                                             | the job status routes                                                                                      |
| Workspace socket     | every workspace page                                                           | `GET /api/ws/[workspaceId]` (our route), drives refetches                                                  |

## admin (51)

| Operation                                                      | Used in                           | Surface | Note                                                                     |
| -------------------------------------------------------------- | --------------------------------- | ------- | ------------------------------------------------------------------------ |
| `GET /admin/audit`                                             | /admin/audit                      | Page    |                                                                          |
| `GET /admin/connections`                                       | /admin/connections                | Page    | finder: search, workspace and active filters, paged; no URLs             |
| `GET /admin/connections/{connection_id}`                       | /admin/connections/[connectionId] | Page    |                                                                          |
| `DELETE /admin/connections/{connection_id}`                    | /admin/connections/[connectionId] | Dialog  |                                                                          |
| `POST /admin/connections/{connection_id}/unlock`               | /admin/connections/[connectionId] | Dialog  |                                                                          |
| `GET /admin/diagnostics`                                       | /admin                            | Page    |                                                                          |
| `GET /admin/diagnostics/{check_id}`                            | /admin                            | Page    |                                                                          |
| `POST /admin/extensions/recalculate`                           | /admin                            | Dialog  |                                                                          |
| `POST /admin/flags`                                            | /admin/flags                      | Page    |                                                                          |
| `DELETE /admin/flags/{flag_name}/{target_user_id}`             | /admin/flags                      | Page    |                                                                          |
| `GET /admin/invoices`                                          | /admin/billing                    | Page    |                                                                          |
| `GET /admin/invoices/{invoice_id}`                             | /admin/billing                    | Page    |                                                                          |
| `GET /admin/migrations`                                        | /admin/migrations                 | Page    | finder: search, workspace, connection and applied filters, paged; no SQL |
| `GET /admin/migrations/{migration_id}`                         | /admin/migrations/[migrationId]   | Page    |                                                                          |
| `POST /admin/migrations/{migration_id}/force-apply`            | /admin/migrations/[migrationId]   | Dialog  |                                                                          |
| `POST /admin/migrations/{migration_id}/rollback`               | /admin/migrations/[migrationId]   | Dialog  |                                                                          |
| `GET /admin/payments`                                          | /admin/billing                    | Page    |                                                                          |
| `GET /admin/payments/{payment_id}`                             | /admin/billing                    | Page    |                                                                          |
| `POST /admin/payments/{payment_id}/refund`                     | /admin/billing                    | Dialog  |                                                                          |
| `GET /admin/stats`                                             | /admin                            | Page    |                                                                          |
| `POST /admin/system-flags`                                     | /admin/flags                      | Page    |                                                                          |
| `POST /admin/system-flags/list`                                | /admin/flags                      | Page    |                                                                          |
| `GET /admin/system-flags/{flag_name}`                          | /admin/flags                      | Page    |                                                                          |
| `GET /admin/system-settings/{key}`                             | /admin/settings                   | Page    |                                                                          |
| `POST /admin/system-settings/{key}`                            | /admin/settings                   | Page    |                                                                          |
| `GET /admin/temp-users`                                        | /admin/users                      | Tab     | temp users                                                               |
| `POST /admin/temp-users`                                       | /admin/users                      | Tab     | temp users                                                               |
| `DELETE /admin/temp-users/{temp_user_id}`                      | /admin/users                      | Tab     | temp users                                                               |
| `GET /admin/users`                                             | /admin/users                      | Page    |                                                                          |
| `POST /admin/users/bulk/ban`                                   | /admin/users                      | Dialog  |                                                                          |
| `GET /admin/users/{target_user_id}`                            | /admin/users/[userId]             | Page    |                                                                          |
| `DELETE /admin/users/{target_user_id}`                         | /admin/users/[userId]             | Dialog  | ban, verify, impersonate, rate limits, keys, delete                      |
| `GET /admin/users/{target_user_id}/api-keys`                   | /admin/users/[userId]             | Page    |                                                                          |
| `DELETE /admin/users/{target_user_id}/api-keys/{key_id}`       | /admin/users/[userId]             | Dialog  | ban, verify, impersonate, rate limits, keys, delete                      |
| `PATCH /admin/users/{target_user_id}/ban`                      | /admin/users/[userId]             | Dialog  | ban, verify, impersonate, rate limits, keys, delete                      |
| `POST /admin/users/{target_user_id}/impersonate`               | /admin/users/[userId]             | Dialog  | ban, verify, impersonate, rate limits, keys, delete                      |
| `PATCH /admin/users/{target_user_id}/verify`                   | /admin/users/[userId]             | Dialog  | ban, verify, impersonate, rate limits, keys, delete                      |
| `GET /admin/users/{user_id}/export`                            | /admin/users/[userId]             | Page    |                                                                          |
| `POST /admin/users/{user_id}/rate-limits`                      | /admin/users/[userId]             | Dialog  | ban, verify, impersonate, rate limits, keys, delete                      |
| `DELETE /admin/users/{user_id}/rate-limits/{endpoint_pattern}` | /admin/users/[userId]             | Dialog  | ban, verify, impersonate, rate limits, keys, delete                      |
| `GET /admin/workspaces`                                        | /admin/workspaces                 | Page    | finder: search, active filter, paged                                     |
| `GET /admin/workspaces/{workspace_id}`                         | /admin/workspaces/[workspaceId]   | Page    |                                                                          |
| `DELETE /admin/workspaces/{workspace_id}`                      | /admin/workspaces/[workspaceId]   | Dialog  |                                                                          |
| `GET /admin/workspaces/{workspace_id}/ai-credits`              | /admin/workspaces/[workspaceId]   | Page    |                                                                          |
| `POST /admin/workspaces/{workspace_id}/ai-credits/deduct`      | /admin/workspaces/[workspaceId]   | Dialog  |                                                                          |
| `POST /admin/workspaces/{workspace_id}/ai-credits/grant`       | /admin/workspaces/[workspaceId]   | Dialog  |                                                                          |
| `GET /admin/workspaces/{workspace_id}/export`                  | /admin/workspaces/[workspaceId]   | Page    |                                                                          |
| `PATCH /admin/workspaces/{workspace_id}/subdomain`             | /admin/workspaces/[workspaceId]   | Dialog  | change subdomain with a required reason; old label stops working         |
| `GET /admin/workspaces/{workspace_id}/subscription`            | /admin/workspaces/[workspaceId]   | Page    |                                                                          |
| `DELETE /admin/workspaces/{workspace_id}/subscription`         | /admin/workspaces/[workspaceId]   | Dialog  |                                                                          |
| `POST /admin/workspaces/{workspace_id}/transfer`               | /admin/workspaces/[workspaceId]   | Dialog  |                                                                          |

## ai (15)

| Operation                                  | Used in                                                                          | Surface    | Note                                             |
| ------------------------------------------ | -------------------------------------------------------------------------------- | ---------- | ------------------------------------------------ |
| `GET /ai/chat/sessions`                    | AI panel (inside a connection); command palette                                  | Panel      | history across connections                       |
| `GET /ai/chat/sessions/{session_id}`       | AI panel (inside a connection)                                                   | Panel      | behind AI_CHAT_ENABLED                           |
| `DELETE /ai/chat/sessions/{session_id}`    | AI panel (inside a connection)                                                   | Panel      | behind AI_CHAT_ENABLED                           |
| `POST /ai/chat/sessions/{session_id}/turn` | AI panel (inside a connection)                                                   | Panel      | behind AI_CHAT_ENABLED                           |
| `GET /ai/quota`                            | AI panel (inside a connection); board card                                       | Panel      |                                                  |
| `GET /ai/status`                           | Shell                                                                            | Background | public; hides AI entry points when off           |
| `GET /ai/{connection_id}/chat/sessions`    | AI panel (inside a connection)                                                   | Panel      |                                                  |
| `POST /ai/{connection_id}/chat/sessions`   | AI panel (inside a connection)                                                   | Panel      |                                                  |
| `POST /ai/{connection_id}/explain`         | AI panel (inside a connection)                                                   | Panel      |                                                  |
| `POST /ai/{connection_id}/optimize`        | /w/[workspaceId]/c/[connectionId]/query; AI panel (inside a connection)          | Panel      |                                                  |
| `POST /ai/{connection_id}/schema-change`   | /w/[workspaceId]/c/[connectionId]/schema; AI panel (inside a connection)         | Panel      | feeds the schema-change flow                     |
| `POST /ai/{connection_id}/sql`             | /w/[workspaceId]/c/[connectionId]/query; AI panel (inside a connection)          | Panel      | SSE; result lands in the editor                  |
| `POST /ai/{connection_id}/sql/migration`   | /w/[workspaceId]/c/[connectionId]/migrations/new; AI panel (inside a connection) | Panel      |                                                  |
| `POST /ai/{connection_id}/task`            | AI panel (inside a connection)                                                   | Panel      | structured answer; task/stream for streamed text |
| `POST /ai/{connection_id}/task/stream`     | AI panel (inside a connection)                                                   | Panel      |                                                  |

## audit (1)

| Operation    | Used in                | Surface | Note            |
| ------------ | ---------------------- | ------- | --------------- |
| `GET /audit` | /w/[workspaceId]/audit | Page    | owner and admin |

## auth (12)

| Operation                         | Used in               | Surface     | Note                                                                         |
| --------------------------------- | --------------------- | ----------- | ---------------------------------------------------------------------------- |
| `POST /auth/change-email/confirm` | /change-email/confirm | Page        |                                                                              |
| `POST /auth/change-email/request` | /account/security     | Dialog      |                                                                              |
| `POST /auth/change-password`      | /account/security     | Page        |                                                                              |
| `POST /auth/forgot-password`      | /forgot-password      | Page        |                                                                              |
| `POST /auth/login`                | /login                | Page        | through /api/session/login; 403 requires_verification sends to /verify-email |
| `POST /auth/logout`               | Shell: account menu   | Popover     | through /api/session/logout                                                  |
| `POST /auth/logout/all`           | /account/security     | Dialog      |                                                                              |
| `POST /auth/refresh`              | /api/session/refresh  | Server-only | also workspace entry                                                         |
| `POST /auth/register`             | /register             | Page        |                                                                              |
| `POST /auth/resend-verification`  | /verify-email, /login | Page        |                                                                              |
| `POST /auth/reset-password`       | /reset-password       | Page        |                                                                              |
| `POST /auth/verify-email`         | /verify-email         | Page        |                                                                              |

## backups (31)

| Operation                                                             | Used in                                                      | Surface    | Note                                                     |
| --------------------------------------------------------------------- | ------------------------------------------------------------ | ---------- | -------------------------------------------------------- |
| `POST /backups/import`                                                | /w/[workspaceId]/c/[connectionId]/backups                    | Dialog     | re-upload a .calyph file under 5 MiB; editor             |
| `GET /backups/restore-sessions/{restore_session_id}`                  | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Page       | resume the wizard after a reload; editor                 |
| `POST /backups/restore-sessions/{restore_session_id}/abort`           | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Dialog     |                                                          |
| `POST /backups/restore-sessions/{restore_session_id}/preflight`       | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Page       | wizard step; the session is read back with GET on reload |
| `POST /backups/restore-sessions/{restore_session_id}/simulate-rewind` | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Page       | wizard step; the session is read back with GET on reload |
| `POST /backups/restore-sessions/{restore_session_id}/snapshot`        | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Page       | wizard step; the session is read back with GET on reload |
| `POST /backups/restore-sessions/{restore_session_id}/snapshot-ack`    | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Page       | wizard step; the session is read back with GET on reload |
| `POST /backups/restore-sessions/{restore_session_id}/start`           | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Page       | wizard step; the session is read back with GET on reload |
| `GET /backups/restore/{job_id}/status`                                | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Background | job poller, every 3 to 5 seconds, bounded                |
| `GET /backups/storage`                                                | /w/[workspaceId]/settings/backup-storage                     | Page       | BYO-S3                                                   |
| `PUT /backups/storage`                                                | /w/[workspaceId]/settings/backup-storage                     | Page       | BYO-S3                                                   |
| `DELETE /backups/storage`                                             | /w/[workspaceId]/settings/backup-storage                     | Page       | BYO-S3                                                   |
| `PATCH /backups/storage/credentials`                                  | /w/[workspaceId]/settings/backup-storage                     | Page       | BYO-S3                                                   |
| `PATCH /backups/storage/limit`                                        | /w/[workspaceId]/settings/backup-storage                     | Page       | BYO-S3                                                   |
| `GET /backups/storage/summary`                                        | /w/[workspaceId]/settings/backup-storage; board card         | Page       |                                                          |
| `GET /backups/{connection_id}`                                        | /w/[workspaceId]/c/[connectionId]/backups; board card        | Page       | bounded polling for running jobs                         |
| `POST /backups/{connection_id}`                                       | /w/[workspaceId]/c/[connectionId]/backups                    | Dialog     | 409 admission payload with suggested_deletions           |
| `POST /backups/{connection_id}/diff`                                  | /w/[workspaceId]/c/[connectionId]/backups (backup drawer)    | Tab        |                                                          |
| `GET /backups/{connection_id}/restore-sessions`                       | /w/[workspaceId]/c/[connectionId]/backups                    | Banner     | Resume restore for open sessions; editor                 |
| `GET /backups/{connection_id}/schedule`                               | /w/[workspaceId]/c/[connectionId]/backups                    | Tab        | Schedule                                                 |
| `POST /backups/{connection_id}/schedule`                              | /w/[workspaceId]/c/[connectionId]/backups                    | Tab        | Schedule                                                 |
| `DELETE /backups/{connection_id}/schedule`                            | /w/[workspaceId]/c/[connectionId]/backups                    | Tab        | Schedule                                                 |
| `GET /backups/{connection_id}/{backup_id}`                            | /w/[workspaceId]/c/[connectionId]/backups                    | Panel      | backup drawer                                            |
| `DELETE /backups/{connection_id}/{backup_id}`                         | /w/[workspaceId]/c/[connectionId]/backups (backup drawer)    | Dialog     |                                                          |
| `GET /backups/{connection_id}/{backup_id}/download`                   | /w/[workspaceId]/c/[connectionId]/backups (backup drawer)    | Popover    |                                                          |
| `GET /backups/{connection_id}/{backup_id}/health`                     | /w/[workspaceId]/c/[connectionId]/backups (backup drawer)    | Card       |                                                          |
| `POST /backups/{connection_id}/{backup_id}/health/drill`              | /w/[workspaceId]/c/[connectionId]/backups (backup drawer)    | Dialog     |                                                          |
| `POST /backups/{connection_id}/{backup_id}/recreate-tables`           | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Panel      | on RESTORE_TABLE_MISSING_LIVE; schema-change flow; admin |
| `POST /backups/{connection_id}/{backup_id}/restore`                   | none                                                         | Not used   | legacy two-phase restore dropped; restore sessions only  |
| `POST /backups/{connection_id}/{backup_id}/restore-proposal`          | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Page       | wizard start                                             |
| `POST /backups/{connection_id}/{backup_id}/restore-sessions`          | /w/[workspaceId]/c/[connectionId]/backups/[backupId]/restore | Page       | wizard start                                             |

## billing (44)

| Operation                                                            | Used in                                              | Surface    | Note                                                     |
| -------------------------------------------------------------------- | ---------------------------------------------------- | ---------- | -------------------------------------------------------- |
| `GET /billing/billing-account`                                       | /account/billing                                     | Page       | personal billing account                                 |
| `PATCH /billing/billing-account`                                     | /account/billing                                     | Page       | personal billing account                                 |
| `POST /billing/checkout`                                             | /w/[workspaceId]/settings/billing/checkout           | Page       | card fields validated client side, passed through unread |
| `POST /billing/checkout/{checkout_intent_id}/authorize`              | /w/[workspaceId]/settings/billing/checkout           | Page       | card fields validated client side, passed through unread |
| `GET /billing/invoices`                                              | /account/billing                                     | Tab        |                                                          |
| `GET /billing/invoices/{invoice_id}`                                 | /account/billing                                     | Tab        |                                                          |
| `GET /billing/invoices/{invoice_id}/pdf`                             | /account/billing                                     | Tab        |                                                          |
| `GET /billing/limits/{workspace_id}`                                 | access module; /w/[workspaceId]/settings/billing     | Background | plan limits for every gated action                       |
| `GET /billing/me/{workspace_id}`                                     | /w/[workspaceId]/settings/billing; Shell: plan badge | Page       |                                                          |
| `GET /billing/payment-instruments`                                   | /account/billing                                     | Tab        |                                                          |
| `POST /billing/payment-instruments`                                  | /account/billing                                     | Dialog     | tokenized only                                           |
| `GET /billing/payment-instruments/{instrument_id}`                   | /account/billing                                     | Tab        |                                                          |
| `DELETE /billing/payment-instruments/{instrument_id}`                | /account/billing                                     | Dialog     |                                                          |
| `GET /billing/plans`                                                 | /w/[workspaceId]/settings/billing/plans              | Page       |                                                          |
| `GET /billing/products`                                              | /w/[workspaceId]/settings/billing/plans              | Page       |                                                          |
| `GET /billing/products/{product_type}/{product_code}`                | /w/[workspaceId]/settings/billing/plans              | Page       |                                                          |
| `POST /billing/purchase-intents`                                     | /w/[workspaceId]/settings/billing/checkout           | Page       |                                                          |
| `GET /billing/purchase-intents/{intent_id}`                          | /w/[workspaceId]/settings/billing/checkout           | Page       |                                                          |
| `GET /billing/rollout-controls`                                      | /admin/billing                                       | Tab        | superadmin                                               |
| `POST /billing/rollout-controls`                                     | /admin/billing                                       | Dialog     | superadmin                                               |
| `GET /billing/rollout-controls/{key}`                                | /admin/billing                                       | Panel      | superadmin                                               |
| `PATCH /billing/rollout-controls/{key}`                              | /admin/billing                                       | Dialog     | superadmin                                               |
| `GET /billing/rollout-controls/{key}/audit`                          | /admin/billing                                       | Panel      | superadmin                                               |
| `POST /billing/webhooks/flutterwave`                                 | none                                                 | Not used   | provider callback                                        |
| `GET /billing/workspace-slots`                                       | /account/billing                                     | Tab        | workspace slots                                          |
| `POST /billing/workspace-slots/checkout`                             | /account/billing/checkout                            | Page       |                                                          |
| `GET /billing/workspace-slots/ledger`                                | /account/billing                                     | Tab        | workspace slots                                          |
| `GET /billing/workspace/{workspace_id}/ai-credits`                   | /w/[workspaceId]/settings/billing                    | Tab        | AI credits                                               |
| `GET /billing/workspace/{workspace_id}/ai-credits/grants`            | /w/[workspaceId]/settings/billing                    | Tab        | AI credits                                               |
| `POST /billing/workspace/{workspace_id}/ai-credits/refills/checkout` | /w/[workspaceId]/settings/billing/checkout           | Page       |                                                          |
| `GET /billing/workspace/{workspace_id}/ai-credits/usage`             | /w/[workspaceId]/settings/billing                    | Tab        | AI credits                                               |
| `GET /billing/workspace/{workspace_id}/billing-account`              | /w/[workspaceId]/settings/billing                    | Tab        |                                                          |
| `PATCH /billing/workspace/{workspace_id}/billing-account`            | /w/[workspaceId]/settings/billing                    | Tab        |                                                          |
| `GET /billing/workspace/{workspace_id}/invoices`                     | /w/[workspaceId]/settings/billing                    | Tab        |                                                          |
| `GET /billing/workspace/{workspace_id}/invoices/{invoice_id}`        | /w/[workspaceId]/settings/billing                    | Tab        |                                                          |
| `GET /billing/workspace/{workspace_id}/invoices/{invoice_id}/pdf`    | /w/[workspaceId]/settings/billing                    | Tab        |                                                          |
| `GET /billing/workspace/{workspace_id}/payments`                     | /w/[workspaceId]/settings/billing                    | Tab        |                                                          |
| `GET /billing/workspace/{workspace_id}/payments/{payment_id}`        | /w/[workspaceId]/settings/billing                    | Tab        |                                                          |
| `GET /billing/workspace/{workspace_id}/purchase-intents`             | /w/[workspaceId]/settings/billing                    | Tab        |                                                          |
| `GET /billing/workspace/{workspace_id}/subscription`                 | /w/[workspaceId]/settings/billing                    | Page       |                                                          |
| `POST /billing/workspace/{workspace_id}/subscription/cancel`         | /w/[workspaceId]/settings/billing                    | Dialog     |                                                          |
| `POST /billing/workspace/{workspace_id}/subscription/downgrade`      | /w/[workspaceId]/settings/billing                    | Dialog     |                                                          |
| `POST /billing/workspace/{workspace_id}/subscription/resume`         | /w/[workspaceId]/settings/billing                    | Dialog     |                                                          |
| `POST /billing/workspace/{workspace_id}/subscription/upgrade`        | /w/[workspaceId]/settings/billing                    | Dialog     |                                                          |

## connections (15)

| Operation                                              | Used in                                                                      | Surface    | Note                                                                                         |
| ------------------------------------------------------ | ---------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------------------------- |
| `GET /connections`                                     | /w/[workspaceId]/connections; board; Shell: connection switcher              | Page       |                                                                                              |
| `POST /connections`                                    | /w/[workspaceId]/connections/new                                             | Page       | SSL_MODE_UNSPECIFIED and workspace policy codes handled inline                               |
| `GET /connections/summary`                             | /w/[workspaceId] (board)                                                     | Card       | pending approvals, failed backups, connections needing attention; refetched on socket events |
| `POST /connections/test`                               | /w/[workspaceId]/connections/new; /w/[workspaceId]/c/[connectionId]/settings | Page       |                                                                                              |
| `GET /connections/{connection_id}`                     | /w/[workspaceId]/c/[connectionId] (layout and overview)                      | Page       |                                                                                              |
| `PATCH /connections/{connection_id}`                   | /w/[workspaceId]/c/[connectionId]/settings                                   | Page       |                                                                                              |
| `DELETE /connections/{connection_id}`                  | /w/[workspaceId]/c/[connectionId]/settings                                   | Dialog     |                                                                                              |
| `POST /connections/{connection_id}/baseline/reonboard` | /w/[workspaceId]/c/[connectionId] overview                                   | Banner     | baseline_required state                                                                      |
| `POST /connections/{connection_id}/baseline/retry`     | /w/[workspaceId]/c/[connectionId] overview                                   | Banner     | baseline_required state                                                                      |
| `POST /connections/{connection_id}/ca-bundle`          | /w/[workspaceId]/c/[connectionId]/settings                                   | Dialog     |                                                                                              |
| `DELETE /connections/{connection_id}/ca-bundle`        | /w/[workspaceId]/c/[connectionId]/settings                                   | Dialog     |                                                                                              |
| `POST /connections/{connection_id}/heartbeat`          | /w/[workspaceId]/c/[connectionId] layout                                     | Background | every 4 minutes while the tab is visible; silent                                             |
| `POST /connections/{connection_id}/ping`               | connection card; /w/[workspaceId]/c/[connectionId] overview                  | Card       |                                                                                              |
| `POST /connections/{connection_id}/refresh`            | /w/[workspaceId]/c/[connectionId] overview                                   | Card       | refresh metadata                                                                             |
| `POST /connections/{connection_id}/ssl-mode`           | /w/[workspaceId]/c/[connectionId]/settings                                   | Dialog     | acknowledge sslmode                                                                          |

## extensions (5)

| Operation                                             | Used in                                                                                         | Surface | Note               |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------- | ------- | ------------------ |
| `GET /extensions/{connection_id}`                     | /w/[workspaceId]/c/[connectionId]/schema/extensions; /w/[workspaceId]/c/[connectionId] overview | Page    |                    |
| `POST /extensions/{connection_id}/enable`             | /w/[workspaceId]/c/[connectionId]/schema/extensions                                             | Panel   | schema-change flow |
| `GET /extensions/{connection_id}/installed`           | /w/[workspaceId]/c/[connectionId]/schema/extensions; /w/[workspaceId]/c/[connectionId] overview | Page    |                    |
| `GET /extensions/{connection_id}/{extension_name}`    | /w/[workspaceId]/c/[connectionId]/schema/extensions                                             | Panel   |                    |
| `DELETE /extensions/{connection_id}/{extension_name}` | /w/[workspaceId]/c/[connectionId]/schema/extensions                                             | Panel   | schema-change flow |

## internal (31)

| Operation                                                         | Used in | Surface  | Note                                       |
| ----------------------------------------------------------------- | ------- | -------- | ------------------------------------------ |
| `POST /internal/sync/apply-due-account-email-changes`             | none    | Not used | backend sweep                              |
| `POST /internal/sync/archive-notifications-lifecycle`             | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/cleanup-expired-invoice-pdfs`                | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/cleanup-migration-retention-records`         | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/cleanup-monitoring-snapshots`                | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/cleanup-old-backups`                         | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/clear-stale-migration-operation-leases`      | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/dispatch-migration-governance-notifications` | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/dispatch-monthly-invoice-digest`             | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/dispatch-notification-outbox`                | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/dispatch-scheduled-backups`                  | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/drain-slow-queries`                          | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/enqueue-migration-approval-reminders`        | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/expire-invites`                              | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/expire-migration-approval-requests`          | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/expire-staged-restore-snapshots`             | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/fulfill-pending-plan-transitions`            | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/garbage-collect-scratch-schemas`             | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/keep-alive-pings`                            | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/mark-abandoned-migration-promotion-runs`     | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/monitoring-snapshots`                        | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/notify-ended-support-sessions`               | none    | Not used | backend sweep                              |
| `POST /internal/sync/prune-migration-projection-cache`            | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/prune-notification-outbox`                   | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/reap-zombie-mutations`                       | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/reconcile-storage-quotas`                    | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/refresh-extension-catalogue`                 | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/renew-due-subscriptions`                     | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/scan-connection-drift`                       | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/sync/weekly-backup-health-checks`                 | none    | Not used | worker-facing, not in the generated client |
| `POST /internal/tasks/pull`                                       | none    | Not used | worker-facing, not in the generated client |

## migrations (74)

| Operation                                                                                      | Used in                                                                       | Surface  | Note                                                                          |
| ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | -------- | ----------------------------------------------------------------------------- |
| `GET /migrations/environments`                                                                 | /w/[workspaceId]/settings/environments                                        | Page     | mutations in dialogs                                                          |
| `POST /migrations/environments`                                                                | /w/[workspaceId]/settings/environments                                        | Page     | mutations in dialogs                                                          |
| `PATCH /migrations/environments/{environment_id}`                                              | /w/[workspaceId]/settings/environments                                        | Page     | mutations in dialogs                                                          |
| `DELETE /migrations/environments/{environment_id}`                                             | /w/[workspaceId]/settings/environments                                        | Page     | mutations in dialogs                                                          |
| `GET /migrations/promotion-runs/{promotion_run_id}`                                            | /w/[workspaceId]/c/[connectionId]/migrations/promote/[runId]                  | Page     |                                                                               |
| `POST /migrations/promotion-runs/{promotion_run_id}/apply`                                     | /w/[workspaceId]/c/[connectionId]/migrations/promote/[runId]                  | Page     | wizard step                                                                   |
| `GET /migrations/promotion-runs/{promotion_run_id}/bundle`                                     | /w/[workspaceId]/c/[connectionId]/migrations/promote/[runId]                  | Page     |                                                                               |
| `POST /migrations/promotion-runs/{promotion_run_id}/cancel`                                    | /w/[workspaceId]/c/[connectionId]/migrations/promote/[runId]                  | Dialog   |                                                                               |
| `POST /migrations/promotion-runs/{promotion_run_id}/drift-check`                               | /w/[workspaceId]/c/[connectionId]/migrations/promote/[runId]                  | Page     | wizard step                                                                   |
| `POST /migrations/promotion-runs/{promotion_run_id}/import`                                    | /w/[workspaceId]/c/[connectionId]/migrations/promote/[runId]                  | Page     | wizard step                                                                   |
| `GET /migrations/{connection_id}`                                                              | /w/[workspaceId]/c/[connectionId]/migrations                                  | Page     | timeline; never re-sorted                                                     |
| `POST /migrations/{connection_id}`                                                             | /w/[workspaceId]/c/[connectionId]/migrations/new                              | Page     |                                                                               |
| `GET /migrations/{connection_id}/admin/diagnostics`                                            | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Tab      | Diagnostics; workspace admin                                                  |
| `POST /migrations/{connection_id}/apply-all`                                                   | /w/[workspaceId]/c/[connectionId]/migrations                                  | Dialog   |                                                                               |
| `GET /migrations/{connection_id}/apply-status`                                                 | /w/[workspaceId]/c/[connectionId]/migrations                                  | Banner   | read on load, focus and reconnect; migration_apply_started is the live signal |
| `GET /migrations/{connection_id}/apply-windows`                                                | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Tab      |                                                                               |
| `POST /migrations/{connection_id}/apply-windows`                                               | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Dialog   | delete needs confirm_delete                                                   |
| `PATCH /migrations/{connection_id}/apply-windows/{window_id}`                                  | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Dialog   | delete needs confirm_delete                                                   |
| `DELETE /migrations/{connection_id}/apply-windows/{window_id}`                                 | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Dialog   | delete needs confirm_delete                                                   |
| `GET /migrations/{connection_id}/approval-requests`                                            | /w/[workspaceId]/c/[connectionId]/migrations/approvals; board card            | Page     |                                                                               |
| `GET /migrations/{connection_id}/conflicts`                                                    | /w/[workspaceId]/c/[connectionId]/migrations                                  | Tab      |                                                                               |
| `POST /migrations/{connection_id}/drift/adopt`                                                 | /w/[workspaceId]/c/[connectionId]/migrations                                  | Dialog   | from the drift banner                                                         |
| `GET /migrations/{connection_id}/events`                                                       | /w/[workspaceId]/c/[connectionId]/migrations/activity                         | Page     |                                                                               |
| `GET /migrations/{connection_id}/events/verify`                                                | /w/[workspaceId]/c/[connectionId]/migrations/activity                         | Card     | chain verification                                                            |
| `PATCH /migrations/{connection_id}/events/{event_id}/retention`                                | /w/[workspaceId]/c/[connectionId]/migrations/activity                         | Dialog   |                                                                               |
| `GET /migrations/{connection_id}/force-audits`                                                 | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Tab      |                                                                               |
| `PATCH /migrations/{connection_id}/force-audits/{audit_id}/retention`                          | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Dialog   |                                                                               |
| `GET /migrations/{connection_id}/governance-policy`                                            | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Page     | owner writes                                                                  |
| `PUT /migrations/{connection_id}/governance-policy`                                            | /w/[workspaceId]/c/[connectionId]/migrations/governance                       | Page     | owner writes                                                                  |
| `GET /migrations/{connection_id}/notifications`                                                | /w/[workspaceId]/c/[connectionId]/migrations/activity                         | Tab      | delivery log                                                                  |
| `POST /migrations/{connection_id}/notifications/claim`                                         | none                                                                          | Not used | for an external delivery worker                                               |
| `POST /migrations/{connection_id}/notifications/dispatch`                                      | /w/[workspaceId]/c/[connectionId]/migrations/activity                         | Dialog   | Deliveries tab: Dispatch now; admin                                           |
| `POST /migrations/{connection_id}/notifications/{notification_id}/cancel`                      | /w/[workspaceId]/c/[connectionId]/migrations/activity                         | Dialog   | Deliveries tab row action; admin                                              |
| `POST /migrations/{connection_id}/notifications/{notification_id}/dead-letter`                 | /w/[workspaceId]/c/[connectionId]/migrations/activity                         | Dialog   | Deliveries tab row action; admin                                              |
| `POST /migrations/{connection_id}/notifications/{notification_id}/failed`                      | none                                                                          | Not used | for an external delivery worker                                               |
| `POST /migrations/{connection_id}/notifications/{notification_id}/retry`                       | /w/[workspaceId]/c/[connectionId]/migrations/activity                         | Dialog   | Deliveries tab row action; admin; idempotency key                             |
| `POST /migrations/{connection_id}/notifications/{notification_id}/sent`                        | none                                                                          | Not used | for an external delivery worker                                               |
| `POST /migrations/{connection_id}/rewind-apply`                                                | /w/[workspaceId]/c/[connectionId]/migrations/revert                           | Page     | rewind path; see migrations.md                                                |
| `POST /migrations/{connection_id}/rewind-plan`                                                 | /w/[workspaceId]/c/[connectionId]/migrations/revert                           | Page     | rewind path; see migrations.md                                                |
| `POST /migrations/{connection_id}/rewind-plan/simulate`                                        | /w/[workspaceId]/c/[connectionId]/migrations/revert                           | Page     | rewind path; see migrations.md                                                |
| `POST /migrations/{connection_id}/rollback-to/{target_migration_id}`                           | /w/[workspaceId]/c/[connectionId]/migrations/revert                           | Page     | rollback-to path; simulate first                                              |
| `POST /migrations/{connection_id}/rollback-to/{target_migration_id}/simulate`                  | /w/[workspaceId]/c/[connectionId]/migrations/revert                           | Page     | rollback-to path; simulate first                                              |
| `GET /migrations/{connection_id}/series`                                                       | /w/[workspaceId]/c/[connectionId]/migrations/branches; Shell: branch switcher | Page     |                                                                               |
| `POST /migrations/{connection_id}/series`                                                      | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Dialog   | create, edit, delete, activate, archive, restore, merge, rebase               |
| `GET /migrations/{connection_id}/series/tree`                                                  | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Page     | canvas                                                                        |
| `GET /migrations/{connection_id}/series/{series_id}`                                           | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Panel    |                                                                               |
| `PATCH /migrations/{connection_id}/series/{series_id}`                                         | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Dialog   | create, edit, delete, activate, archive, restore, merge, rebase               |
| `DELETE /migrations/{connection_id}/series/{series_id}`                                        | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Dialog   | create, edit, delete, activate, archive, restore, merge, rebase               |
| `POST /migrations/{connection_id}/series/{series_id}/activate`                                 | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Dialog   | create, edit, delete, activate, archive, restore, merge, rebase               |
| `POST /migrations/{connection_id}/series/{series_id}/archive`                                  | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Dialog   | create, edit, delete, activate, archive, restore, merge, rebase               |
| `POST /migrations/{connection_id}/series/{series_id}/restore`                                  | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Dialog   | create, edit, delete, activate, archive, restore, merge, rebase               |
| `POST /migrations/{connection_id}/series/{series_id}/simulate`                                 | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Panel    |                                                                               |
| `GET /migrations/{connection_id}/series/{source_series_id}/compare/{target_series_id}`         | /w/[workspaceId]/c/[connectionId]/migrations/branches/compare                 | Page     |                                                                               |
| `POST /migrations/{connection_id}/series/{source_series_id}/merge`                             | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Dialog   | create, edit, delete, activate, archive, restore, merge, rebase               |
| `GET /migrations/{connection_id}/series/{source_series_id}/merge-conflicts/{target_series_id}` | /w/[workspaceId]/c/[connectionId]/migrations/branches/compare                 | Page     |                                                                               |
| `POST /migrations/{connection_id}/series/{source_series_id}/rebase`                            | /w/[workspaceId]/c/[connectionId]/migrations/branches                         | Dialog   | create, edit, delete, activate, archive, restore, merge, rebase               |
| `POST /migrations/{connection_id}/validate`                                                    | /w/[workspaceId]/c/[connectionId]/migrations/new                              | Page     |                                                                               |
| `GET /migrations/{connection_id}/{migration_id}`                                               | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Page     |                                                                               |
| `DELETE /migrations/{connection_id}/{migration_id}`                                            | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Dialog   |                                                                               |
| `POST /migrations/{connection_id}/{migration_id}/apply`                                        | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Dialog   | confirm token flow                                                            |
| `POST /migrations/{connection_id}/{migration_id}/approval-cancel`                              | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Dialog   |                                                                               |
| `GET /migrations/{connection_id}/{migration_id}/approval-comments`                             | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Tab      |                                                                               |
| `POST /migrations/{connection_id}/{migration_id}/approval-comments`                            | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Tab      |                                                                               |
| `POST /migrations/{connection_id}/{migration_id}/approval-requests`                            | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Dialog   |                                                                               |
| `POST /migrations/{connection_id}/{migration_id}/approval-reviews`                             | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Dialog   |                                                                               |
| `GET /migrations/{connection_id}/{migration_id}/approval-status`                               | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Card     |                                                                               |
| `GET /migrations/{connection_id}/{migration_id}/conflict-diff`                                 | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Tab      |                                                                               |
| `POST /migrations/{connection_id}/{migration_id}/explain-conflicts`                            | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Panel    | conflict resolution                                                           |
| `GET /migrations/{connection_id}/{migration_id}/export`                                        | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Popover  |                                                                               |
| `POST /migrations/{connection_id}/{migration_id}/resolve`                                      | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Panel    | conflict resolution                                                           |
| `POST /migrations/{connection_id}/{migration_id}/rollback`                                     | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Dialog   | confirm token flow                                                            |
| `POST /migrations/{connection_id}/{migration_id}/split`                                        | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Panel    | conflict resolution                                                           |
| `POST /migrations/{connection_id}/{migration_id}/suggest-rename-resolution`                    | /w/[workspaceId]/c/[connectionId]/migrations/[migrationId]                    | Panel    | conflict resolution                                                           |
| `POST /migrations/{source_connection_id}/series/{series_id}/promotion-runs`                    | /w/[workspaceId]/c/[connectionId]/migrations/promote                          | Page     | starts the wizard                                                             |

## monitoring (21)

| Operation                                                            | Used in                                                                                  | Surface | Note                                                  |
| -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | ------- | ----------------------------------------------------- |
| `GET /monitoring/{connection_id}/bloat`                              | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/cache`                              | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/checkpoints`                        | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/connections`                        | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `POST /monitoring/{connection_id}/findings/{metric}/actions/execute` | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Dialog  |                                                       |
| `GET /monitoring/{connection_id}/findings/{metric}/actions/preview`  | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Panel   |                                                       |
| `GET /monitoring/{connection_id}/health-report`                      | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Page    | primary dashboard; Business plan                      |
| `GET /monitoring/{connection_id}/history`                            | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | Business plan                                         |
| `GET /monitoring/{connection_id}/indexes`                            | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/locks`                              | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/overview`                           | /w/[workspaceId]/c/[connectionId]/monitoring; /w/[workspaceId]/c/[connectionId] overview | Page    |                                                       |
| `GET /monitoring/{connection_id}/queries`                            | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `POST /monitoring/{connection_id}/recommendations`                   | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | Business plan                                         |
| `POST /monitoring/{connection_id}/recommendations/apply`             | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Dialog  |                                                       |
| `GET /monitoring/{connection_id}/replication`                        | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/seq-scans`                          | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/tables`                             | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/temp-files`                         | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/transactions`                       | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/vacuum`                             | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |
| `GET /monitoring/{connection_id}/xid`                                | /w/[workspaceId]/c/[connectionId]/monitoring                                             | Tab     | one chart group; restricted envelope shown as a state |

## notifications (10)

| Operation                                        | Used in                     | Surface    | Note                                  |
| ------------------------------------------------ | --------------------------- | ---------- | ------------------------------------- |
| `GET /notifications`                             | Shell: bell; /notifications | Popover    | full list on the page; trash is a tab |
| `PATCH /notifications/read-all`                  | Shell: bell; /notifications | Popover    | row actions                           |
| `DELETE /notifications/trash`                    | /notifications              | Dialog     |                                       |
| `GET /notifications/unread-count`                | Shell: bell                 | Background |                                       |
| `DELETE /notifications/{notification_id}`        | /notifications              | Popover    | soft delete, toast with undo          |
| `DELETE /notifications/{notification_id}/hard`   | /notifications              | Dialog     |                                       |
| `PATCH /notifications/{notification_id}/pin`     | Shell: bell; /notifications | Popover    | row actions                           |
| `PATCH /notifications/{notification_id}/read`    | Shell: bell; /notifications | Popover    | row actions                           |
| `PATCH /notifications/{notification_id}/restore` | Shell: bell; /notifications | Popover    | row actions                           |
| `PATCH /notifications/{notification_id}/unread`  | Shell: bell; /notifications | Popover    | row actions                           |

## query (11)

| Operation                                        | Used in                                 | Surface | Note                             |
| ------------------------------------------------ | --------------------------------------- | ------- | -------------------------------- |
| `POST /query/{connection_id}/cancel`             | /w/[workspaceId]/c/[connectionId]/query | Page    | stream is SSE                    |
| `POST /query/{connection_id}/describe`           | /w/[workspaceId]/c/[connectionId]/query | Tab     | Chart tab; column kinds for axes |
| `POST /query/{connection_id}/execute`            | /w/[workspaceId]/c/[connectionId]/query | Page    | stream is SSE                    |
| `POST /query/{connection_id}/explain`            | /w/[workspaceId]/c/[connectionId]/query | Tab     | plan tab in results              |
| `POST /query/{connection_id}/explain-ai`         | /w/[workspaceId]/c/[connectionId]/query | Panel   | AI panel, SSE                    |
| `GET /query/{connection_id}/history`             | /w/[workspaceId]/c/[connectionId]/query | Tab     |                                  |
| `DELETE /query/{connection_id}/history`          | /w/[workspaceId]/c/[connectionId]/query | Dialog  |                                  |
| `GET /query/{connection_id}/saved`               | /w/[workspaceId]/c/[connectionId]/query | Tab     |                                  |
| `POST /query/{connection_id}/saved`              | /w/[workspaceId]/c/[connectionId]/query | Dialog  |                                  |
| `DELETE /query/{connection_id}/saved/{query_id}` | /w/[workspaceId]/c/[connectionId]/query | Dialog  |                                  |
| `POST /query/{connection_id}/stream`             | /w/[workspaceId]/c/[connectionId]/query | Page    | stream is SSE                    |

## schema-editor (58)

| Operation                                                                       | Used in                                                                                                                                                    | Surface    | Note                                                                                                                                                 |
| ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /schema/column-types`                                                      | none                                                                                                                                                       | Not used   | not called at runtime; the catalogue is a static constant so dialogs open without a fetch; the route is the reference the constant is synced against |
| `POST /schema/diff`                                                             | /w/[workspaceId]/c/[connectionId]/schema/compare                                                                                                           | Page       | compare two connections; 202 then poll; 5 per minute                                                                                                 |
| `GET /schema/diff/{job_id}/status`                                              | /w/[workspaceId]/c/[connectionId]/schema/compare                                                                                                           | Background | job poller                                                                                                                                           |
| `GET /schema/index-methods`                                                     | /w/[workspaceId]/c/[connectionId]/schema                                                                                                                   | Background | loaded once, cached for the session                                                                                                                  |
| `GET /schema/policy-capabilities`                                               | /w/[workspaceId]/c/[connectionId]/schema                                                                                                                   | Background | loaded once, cached for the session                                                                                                                  |
| `GET /schema/{connection_id}`                                                   | /w/[workspaceId]/c/[connectionId]/schema/[schema]                                                                                                          | Page       | Diagram view of the schema; refetch on schema_changed, never poll                                                                                    |
| `GET /schema/{connection_id}/access-matrix`                                     | /w/[workspaceId]/c/[connectionId]/schema/[schema]                                                                                                          | Tab        | Access tab                                                                                                                                           |
| `POST /schema/{connection_id}/columns`                                          | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Columns tab; schema-change flow                                                                                                                      |
| `PATCH /schema/{connection_id}/columns`                                         | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Columns tab; schema-change flow                                                                                                                      |
| `DELETE /schema/{connection_id}/columns`                                        | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Columns tab; schema-change flow                                                                                                                      |
| `GET /schema/{connection_id}/constraints`                                       | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]                                                                                                  | Tab        | Constraints and Relationships tabs, filtered to the table                                                                                            |
| `POST /schema/{connection_id}/constraints/check`                                | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Constraints and Relationships tabs; schema-change flow                                                                                               |
| `POST /schema/{connection_id}/constraints/fk`                                   | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Constraints and Relationships tabs; schema-change flow                                                                                               |
| `PUT /schema/{connection_id}/constraints/fk/{constraint_name}`                  | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Constraints and Relationships tabs; schema-change flow                                                                                               |
| `PATCH /schema/{connection_id}/constraints/fk/{constraint_name}/rename`         | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Constraints and Relationships tabs; schema-change flow                                                                                               |
| `POST /schema/{connection_id}/constraints/pk`                                   | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Constraints and Relationships tabs; schema-change flow                                                                                               |
| `POST /schema/{connection_id}/constraints/unique`                               | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Constraints and Relationships tabs; schema-change flow                                                                                               |
| `GET /schema/{connection_id}/constraints/{constraint_name}`                     | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]                                                                                                  | Panel      | Constraints and Relationships tabs                                                                                                                   |
| `DELETE /schema/{connection_id}/constraints/{constraint_name}`                  | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Constraints and Relationships tabs; schema-change flow                                                                                               |
| `GET /schema/{connection_id}/enums`                                             | /w/[workspaceId]/c/[connectionId]/schema/[schema]/types; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (enum field editor); column type picker | Page       |                                                                                                                                                      |
| `POST /schema/{connection_id}/enums`                                            | /w/[workspaceId]/c/[connectionId]/schema/[schema]/types                                                                                                    | Panel      | schema-change flow                                                                                                                                   |
| `DELETE /schema/{connection_id}/enums/{enum_name}`                              | /w/[workspaceId]/c/[connectionId]/schema/[schema]/types                                                                                                    | Panel      | schema-change flow                                                                                                                                   |
| `POST /schema/{connection_id}/enums/{enum_name}/values`                         | /w/[workspaceId]/c/[connectionId]/schema/[schema]/types                                                                                                    | Panel      | schema-change flow                                                                                                                                   |
| `PATCH /schema/{connection_id}/enums/{enum_name}/values`                        | /w/[workspaceId]/c/[connectionId]/schema/[schema]/types                                                                                                    | Panel      | schema-change flow                                                                                                                                   |
| `DELETE /schema/{connection_id}/enums/{enum_name}/values/{value}`               | /w/[workspaceId]/c/[connectionId]/schema/[schema]/types                                                                                                    | Not used   | always blocked (ENUM_VALUE_DROP_UNSUPPORTED); the control is shown disabled with the reason                                                          |
| `POST /schema/{connection_id}/grants`                                           | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |
| `DELETE /schema/{connection_id}/grants`                                         | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |
| `POST /schema/{connection_id}/indexes`                                          | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Indexes tab; schema-change flow                                                                                                                      |
| `DELETE /schema/{connection_id}/indexes/{index_name}`                           | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Indexes tab; schema-change flow                                                                                                                      |
| `PATCH /schema/{connection_id}/indexes/{index_name}/rename`                     | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Indexes tab; schema-change flow                                                                                                                      |
| `GET /schema/{connection_id}/pending-changes`                                   | /w/[workspaceId]/c/[connectionId]/schema                                                                                                                   | Banner     | schema, table and object level                                                                                                                       |
| `GET /schema/{connection_id}/projected`                                         | /w/[workspaceId]/c/[connectionId]/schema/[schema]                                                                                                          | Page       | live or projected toggle                                                                                                                             |
| `GET /schema/{connection_id}/schema-epochs`                                     | /w/[workspaceId]/c/[connectionId]/schema                                                                                                                   | Background | source of base_schema_epoch                                                                                                                          |
| `GET /schema/{connection_id}/schemas`                                           | Schema dropdown (Tables, Schema, Query)                                                                                                                    | Popover    | defaults to the workspace default schema, else public                                                                                                |
| `GET /schema/{connection_id}/sequences`                                         | /w/[workspaceId]/c/[connectionId]/schema/[schema]/sequences                                                                                                | Page       |                                                                                                                                                      |
| `POST /schema/{connection_id}/sequences`                                        | /w/[workspaceId]/c/[connectionId]/schema/[schema]/sequences                                                                                                | Panel      | schema-change flow                                                                                                                                   |
| `GET /schema/{connection_id}/sequences/{sequence_name}`                         | /w/[workspaceId]/c/[connectionId]/schema/[schema]/sequences                                                                                                | Panel      |                                                                                                                                                      |
| `PATCH /schema/{connection_id}/sequences/{sequence_name}`                       | /w/[workspaceId]/c/[connectionId]/schema/[schema]/sequences                                                                                                | Panel      | schema-change flow                                                                                                                                   |
| `DELETE /schema/{connection_id}/sequences/{sequence_name}`                      | /w/[workspaceId]/c/[connectionId]/schema/[schema]/sequences                                                                                                | Panel      | schema-change flow                                                                                                                                   |
| `GET /schema/{connection_id}/tables`                                            | /w/[workspaceId]/c/[connectionId]/schema/[schema]                                                                                                          | Page       | blueprint list: tables, views, materialized views, partitioned; comment, pending changes, projection banner; no per-table follow-up calls            |
| `POST /schema/{connection_id}/tables`                                           | /w/[workspaceId]/c/[connectionId]/tables; /w/[workspaceId]/c/[connectionId]/schema/[schema]                                                                | Panel      | create table from either list; schema-change flow                                                                                                    |
| `GET /schema/{connection_id}/tables/{table_name}`                               | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel, field editors)      | Page       | one query feeds the structure tabs in both places and picks each field editor                                                                        |
| `DELETE /schema/{connection_id}/tables/{table_name}`                            | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]                                                                                                  | Panel      | table header; schema-change flow                                                                                                                     |
| `PUT /schema/{connection_id}/tables/{table_name}/columns/{column_name}`         | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Columns tab; schema-change flow                                                                                                                      |
| `PUT /schema/{connection_id}/tables/{table_name}/columns/{column_name}/comment` | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Columns tab; schema-change flow                                                                                                                      |
| `PUT /schema/{connection_id}/tables/{table_name}/comment`                       | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]                                                                                                  | Panel      | table header; schema-change flow                                                                                                                     |
| `GET /schema/{connection_id}/tables/{table_name}/grants`                        | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Tab        | Security tab                                                                                                                                         |
| `GET /schema/{connection_id}/tables/{table_name}/policies`                      | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Tab        | Security tab                                                                                                                                         |
| `POST /schema/{connection_id}/tables/{table_name}/policies`                     | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |
| `PATCH /schema/{connection_id}/tables/{table_name}/policies/{policy_name}`      | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |
| `DELETE /schema/{connection_id}/tables/{table_name}/policies/{policy_name}`     | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |
| `GET /schema/{connection_id}/tables/{table_name}/projected`                     | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Tab        | Definition tab; live against projected                                                                                                               |
| `GET /schema/{connection_id}/tables/{table_name}/referencing-foreign-keys`      | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Tab        | Relationships tab; incoming references                                                                                                               |
| `PATCH /schema/{connection_id}/tables/{table_name}/rename`                      | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]                                                                                                  | Panel      | table header; schema-change flow                                                                                                                     |
| `POST /schema/{connection_id}/tables/{table_name}/rls/disable`                  | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |
| `POST /schema/{connection_id}/tables/{table_name}/rls/enable`                   | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |
| `POST /schema/{connection_id}/tables/{table_name}/rls/force`                    | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |
| `POST /schema/{connection_id}/tables/{table_name}/rls/no-force`                 | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel)                     | Panel      | Security tab; schema-change flow                                                                                                                     |

## schema-intelligence (9)

| Operation                                                | Used in                                                                                                                                | Surface    | Note                                               |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------- | -------------------------------------------------- |
| `POST /schema/{connection_id}/auto-migrate`              | /w/[workspaceId]/c/[connectionId]/schema                                                                                               | Dialog     | generate a migration from edits since the snapshot |
| `POST /schema/{connection_id}/diff`                      | /w/[workspaceId]/c/[connectionId]/schema/compare                                                                                       | Page       | one tab per source: connection, SQL, backup file   |
| `POST /schema/{connection_id}/diff-against-calyph`       | /w/[workspaceId]/c/[connectionId]/schema/compare                                                                                       | Page       | one tab per source: connection, SQL, backup file   |
| `POST /schema/{connection_id}/diff-against-sql`          | /w/[workspaceId]/c/[connectionId]/schema/compare                                                                                       | Page       | one tab per source: connection, SQL, backup file   |
| `POST /schema/{connection_id}/diff-migration`            | /w/[workspaceId]/c/[connectionId]/schema/compare                                                                                       | Dialog     | save a reviewed diff as a migration                |
| `GET /schema/{connection_id}/export`                     | /w/[workspaceId]/c/[connectionId]/schema/[schema]                                                                                      | Popover    | export schema as SQL; not JSON                     |
| `POST /schema/{connection_id}/history-diff`              | /w/[workspaceId]/c/[connectionId]/migrations                                                                                           | Panel      | compare two versions from the timeline             |
| `POST /schema/{connection_id}/snapshot`                  | /w/[workspaceId]/c/[connectionId]/schema                                                                                               | Background | taken on entering the Schema section               |
| `GET /schema/{connection_id}/tables/{table_name}/export` | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel) | Tab        | Definition tab; DDL                                |

## support (27)

| Operation                                                                          | Used in                                                         | Surface  | Note                                                                      |
| ---------------------------------------------------------------------------------- | --------------------------------------------------------------- | -------- | ------------------------------------------------------------------------- |
| `GET /support/access-requests`                                                     | /admin/support                                                  | Page     | my requests; Enter code on live pending ones                              |
| `POST /support/access-requests`                                                    | /admin/support                                                  | Page     | request: workspace id, ticket, reason; grant_id kept in the URL           |
| `GET /support/access-requests/{grant_id}`                                          | /admin/support                                                  | Page     | reload of the code step from ?grant=                                      |
| `POST /support/access-requests/{grant_id}/verify`                                  | /admin/support                                                  | Page     | code step; through /api/session/support, token kept in an httpOnly cookie |
| `GET /support/account-recovery/cases`                                              | /admin/recovery; /admin (count)                                 | Page     | Awaiting my approval tab is the second approver's worklist                |
| `POST /support/account-recovery/cases`                                             | /admin/users/[userId]                                           | Dialog   | Start recovery; hidden for superadmins and self                           |
| `GET /support/account-recovery/cases/{case_id}`                                    | /admin/recovery/[caseId]                                        | Page     | case, verification and actions                                            |
| `POST /support/account-recovery/cases/{case_id}/close`                             | /admin/recovery/[caseId]                                        | Dialog   | a held email change still applies                                         |
| `GET /support/account-recovery/cases/{case_id}/email-changes`                      | /admin/recovery/[caseId]                                        | Tab      | change history                                                            |
| `POST /support/account-recovery/cases/{case_id}/email-changes`                     | /admin/recovery/[caseId]                                        | Dialog   | masked address only; needs a second approver                              |
| `GET /support/account-recovery/cases/{case_id}/email-changes/{change_id}`          | none                                                            | Not used | the case read carries the latest change                                   |
| `POST /support/account-recovery/cases/{case_id}/email-changes/{change_id}/approve` | /admin/recovery/[caseId]                                        | Dialog   | a different superadmin; typed confirmation                                |
| `POST /support/account-recovery/cases/{case_id}/password-reset`                    | /admin/recovery/[caseId]                                        | Dialog   | needs a verification under 24 hours                                       |
| `POST /support/account-recovery/cases/{case_id}/revoke-sessions`                   | /admin/recovery/[caseId]                                        | Dialog   | needs a verification under 24 hours                                       |
| `POST /support/account-recovery/cases/{case_id}/verification`                      | /admin/recovery/[caseId]                                        | Dialog   | method and mandatory note                                                 |
| `POST /support/account-recovery/email-changes/apply-now`                           | /account-recovery/email-change/apply                            | Page     | public; POST on click, never on load                                      |
| `POST /support/account-recovery/email-changes/cancel`                              | /account-recovery/email-change/cancel                           | Page     | public; POST on click, never on load                                      |
| `GET /support/session`                                                             | /admin/support/session                                          | Banner   | ticket and countdown; 401 SUPPORT_SESSION_ENDED ends it                   |
| `GET /support/session/backups`                                                     | /admin/support/session                                          | Tab      | backups and restores; failure_code as given                               |
| `GET /support/session/connections`                                                 | /admin/support/session                                          | Page     | lease and import slot state; null is Unknown                              |
| `POST /support/session/connections/{connection_id}/free-import-slots`              | /admin/support/session                                          | Dialog   | only when import_slots_in_use > 0                                         |
| `POST /support/session/connections/{connection_id}/release-apply-lease`            | /admin/support/session                                          | Dialog   | only when apply_lease.renewing is false                                   |
| `POST /support/session/end`                                                        | /admin/support/session                                          | Dialog   | clears the support cookie                                                 |
| `GET /support/session/migrations`                                                  | /admin/support/session                                          | Tab      | ids and states only                                                       |
| `GET /support/session/workspace`                                                   | /admin/support/session                                          | Card     | counts only                                                               |
| `GET /workspaces/{workspace_id}/support-access`                                    | /w/[workspaceId]/settings/support-access; Shell: support banner | Page     | owner and admin; banner while a session is active                         |
| `POST /workspaces/{workspace_id}/support-access/{grant_id}/revoke`                 | /w/[workspaceId]/settings/support-access; Shell: support banner | Dialog   | ends an active session at once                                            |

## system (4)

| Operation           | Used in | Surface  | Note     |
| ------------------- | ------- | -------- | -------- |
| `GET /`             | none    | Not used | ops only |
| `GET /health`       | none    | Not used | ops only |
| `GET /health/ready` | none    | Not used | ops only |
| `GET /ready`        | none    | Not used | ops only |

## tables (32)

| Operation                                                            | Used in                                                                                                                                | Surface    | Note                                                                                    |
| -------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ---------- | --------------------------------------------------------------------------------------- |
| `GET /tables/{connection_id}`                                        | /w/[workspaceId]/c/[connectionId]/tables                                                                                               | Page       | data list for the chosen schema: type, size, row estimate, column count; opens the grid |
| `GET /tables/{connection_id}/display-columns`                        | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]                   | Background | loaded once per connection; labels every foreign key dropdown                           |
| `PUT /tables/{connection_id}/display-columns`                        | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel) | Popover    | Columns tab, column menu: use as display column; owner and admin                        |
| `POST /tables/{connection_id}/import/chunk`                          | /w/[workspaceId]/c/[connectionId]/tables/import                                                                                        | Page       | import wizard; see import.md                                                            |
| `POST /tables/{connection_id}/import/complete`                       | /w/[workspaceId]/c/[connectionId]/tables/import                                                                                        | Page       | import wizard; see import.md                                                            |
| `POST /tables/{connection_id}/import/init`                           | /w/[workspaceId]/c/[connectionId]/tables/import                                                                                        | Page       | import wizard; see import.md                                                            |
| `POST /tables/{connection_id}/import/schema/add-missing-columns`     | /w/[workspaceId]/c/[connectionId]/tables/import                                                                                        | Panel      | wizard step; schema-change flow                                                         |
| `POST /tables/{connection_id}/import/schema/add-post-import-indexes` | /w/[workspaceId]/c/[connectionId]/tables/import                                                                                        | Panel      | wizard step; schema-change flow                                                         |
| `POST /tables/{connection_id}/import/schema/create-table`            | /w/[workspaceId]/c/[connectionId]/tables/import                                                                                        | Panel      | wizard step; schema-change flow                                                         |
| `GET /tables/{connection_id}/sensitive-columns`                      | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel) | Tab        | Security tab; masks values in the grid                                                  |
| `PUT /tables/{connection_id}/sensitive-columns`                      | /w/[workspaceId]/c/[connectionId]/schema/[schema]/[table]; /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table] (Structure panel) | Dialog     | Security tab; admin and owner                                                           |
| `GET /tables/{connection_id}/{table_name}/export/csv`                | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Popover    | Rows tab export menu; truncation headers shown                                          |
| `GET /tables/{connection_id}/{table_name}/export/json`               | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Popover    | Rows tab export menu; truncation headers shown                                          |
| `GET /tables/{connection_id}/{table_name}/locks`                     | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Background | who is editing which row                                                                |
| `GET /tables/{connection_id}/{table_name}/pk`                        | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Background | primary key, epoch and pending changes                                                  |
| `POST /tables/{connection_id}/{table_name}/rows`                     | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Panel      | row panel; see spreadsheet.md                                                           |
| `PATCH /tables/{connection_id}/{table_name}/rows`                    | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Page       | inline edit or row panel when the key is composite or holds /; body pk                  |
| `POST /tables/{connection_id}/{table_name}/rows/bulk-delete`         | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Dialog     | preview then confirm                                                                    |
| `POST /tables/{connection_id}/{table_name}/rows/bulk-update`         | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Dialog     | preview then confirm                                                                    |
| `POST /tables/{connection_id}/{table_name}/rows/delete`              | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Dialog     | preview then confirm; composite keys or keys with /                                     |
| `POST /tables/{connection_id}/{table_name}/rows/lock`                | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Background | claim, renew, release for composite keys or keys with /                                 |
| `PUT /tables/{connection_id}/{table_name}/rows/lock`                 | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Background | claim, renew, release for composite keys or keys with /                                 |
| `DELETE /tables/{connection_id}/{table_name}/rows/lock`              | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Background | claim, renew, release for composite keys or keys with /                                 |
| `POST /tables/{connection_id}/{table_name}/rows/query`               | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Page       | the grid                                                                                |
| `POST /tables/{connection_id}/{table_name}/rows/undo`                | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Toast      | undo for composite keys or keys with /                                                  |
| `PATCH /tables/{connection_id}/{table_name}/rows/{pk_value}`         | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Page       | inline edit with row_version                                                            |
| `DELETE /tables/{connection_id}/{table_name}/rows/{pk_value}`        | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Dialog     | preview then confirm                                                                    |
| `POST /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`     | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Background | claim, renew about every 15s, release                                                   |
| `PUT /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`      | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Background | claim, renew about every 15s, release                                                   |
| `DELETE /tables/{connection_id}/{table_name}/rows/{pk_value}/lock`   | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Background | claim, renew about every 15s, release                                                   |
| `POST /tables/{connection_id}/{table_name}/rows/{pk_value}/undo`     | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Toast      | undo action                                                                             |
| `GET /tables/{connection_id}/{table_name}/stream`                    | /w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]                                                                              | Page       | load everything (SSE)                                                                   |

## teams (29)

| Operation                                                          | Used in                                | Surface  | Note                                                            |
| ------------------------------------------------------------------ | -------------------------------------- | -------- | --------------------------------------------------------------- |
| `POST /teams/invites/{token}/accept`                               | /invite/[token]                        | Page     | account token                                                   |
| `POST /teams/share-links/{token}/redeem`                           | /share/[token]                         | Page     | through /api/session/share                                      |
| `GET /teams/workspaces`                                            | /workspaces; Shell: workspace switcher | Page     |                                                                 |
| `POST /teams/workspaces`                                           | /workspaces                            | Dialog   |                                                                 |
| `GET /teams/workspaces/by-slug/{slug}`                             | none                                   | Not used | URLs use ids, as decided                                        |
| `GET /teams/workspaces/by-subdomain/{label}`                       | none                                   | Not used | no subdomain app; URLs use ids, as decided                      |
| `PATCH /teams/workspaces/{workspace_id}`                           | /w/[workspaceId]/settings/general      | Page     | rename; admin and owner; workspace_updated refetches other tabs |
| `DELETE /teams/workspaces/{workspace_id}`                          | /w/[workspaceId]/settings/general      | Dialog   | owner; typed confirmation                                       |
| `POST /teams/workspaces/{workspace_id}/ca-bundle`                  | /w/[workspaceId]/settings/security     | Dialog   |                                                                 |
| `DELETE /teams/workspaces/{workspace_id}/ca-bundle`                | /w/[workspaceId]/settings/security     | Dialog   |                                                                 |
| `GET /teams/workspaces/{workspace_id}/default-schema`              | /w/[workspaceId]/settings/general      | Page     |                                                                 |
| `PATCH /teams/workspaces/{workspace_id}/default-schema`            | /w/[workspaceId]/settings/general      | Page     |                                                                 |
| `POST /teams/workspaces/{workspace_id}/invite`                     | /w/[workspaceId]/members               | Dialog   |                                                                 |
| `GET /teams/workspaces/{workspace_id}/invites`                     | /w/[workspaceId]/members               | Tab      | Pending invites; admin                                          |
| `DELETE /teams/workspaces/{workspace_id}/invites/{invite_id}`      | /w/[workspaceId]/members               | Dialog   | revoke; 204 or 404 both remove the row                          |
| `POST /teams/workspaces/{workspace_id}/invites/{invite_id}/resend` | /w/[workspaceId]/members               | Popover  | row action; rotates the link, restarts 7 days                   |
| `DELETE /teams/workspaces/{workspace_id}/leave`                    | /w/[workspaceId]/settings/general      | Dialog   |                                                                 |
| `GET /teams/workspaces/{workspace_id}/members`                     | /w/[workspaceId]/members; board card   | Page     |                                                                 |
| `PATCH /teams/workspaces/{workspace_id}/members/{target_user_id}`  | /w/[workspaceId]/members               | Popover  | role menu                                                       |
| `DELETE /teams/workspaces/{workspace_id}/members/{target_user_id}` | /w/[workspaceId]/members               | Dialog   |                                                                 |
| `GET /teams/workspaces/{workspace_id}/resolve`                     | /w/[workspaceId]/settings/general      | Page     | shows the current subdomain target; read-only                   |
| `GET /teams/workspaces/{workspace_id}/security-policy`             | /w/[workspaceId]/settings/security     | Page     | owner                                                           |
| `PATCH /teams/workspaces/{workspace_id}/security-policy`           | /w/[workspaceId]/settings/security     | Page     | owner                                                           |
| `GET /teams/workspaces/{workspace_id}/share-links`                 | /w/[workspaceId]/share-links           | Page     |                                                                 |
| `POST /teams/workspaces/{workspace_id}/share-links`                | /w/[workspaceId]/share-links           | Dialog   |                                                                 |
| `DELETE /teams/workspaces/{workspace_id}/share-links/{token}`      | /w/[workspaceId]/share-links           | Dialog   |                                                                 |
| `POST /teams/workspaces/{workspace_id}/share-links/{token}/redeem` | none                                   | Not used | compatibility path; the unqualified redeem route is used        |
| `PATCH /teams/workspaces/{workspace_id}/subdomain`                 | /w/[workspaceId]/settings/general      | Page     |                                                                 |
| `POST /teams/workspaces/{workspace_id}/transfer-ownership`         | /w/[workspaceId]/members               | Dialog   | owner                                                           |

## users (13)

| Operation                            | Used in                                               | Surface | Note                                                                               |
| ------------------------------------ | ----------------------------------------------------- | ------- | ---------------------------------------------------------------------------------- |
| `GET /users/avatar-options`          | /account/profile                                      | Popover |                                                                                    |
| `GET /users/me`                      | Shell: account menu; /account/profile                 | Shell   |                                                                                    |
| `PATCH /users/me`                    | /account/profile                                      | Page    |                                                                                    |
| `DELETE /users/me`                   | /account/security                                     | Dialog  | needs an interactive JWT                                                           |
| `GET /users/me/api-keys`             | /account/api-keys; /w/[workspaceId]/settings/api-keys | Page    | account token lists every workspace's keys; workspace token lists this workspace's |
| `POST /users/me/api-keys`            | /w/[workspaceId]/settings/api-keys                    | Dialog  | secret shown once; keys are workspace-scoped, an account token is refused          |
| `DELETE /users/me/api-keys/{key_id}` | /account/api-keys; /w/[workspaceId]/settings/api-keys | Dialog  |                                                                                    |
| `POST /users/me/avatar`              | /account/profile                                      | Popover |                                                                                    |
| `DELETE /users/me/avatar`            | /account/profile                                      | Popover |                                                                                    |
| `GET /users/me/onboarding`           | /welcome                                              | Page    | first-run steps: name, then connection                                             |
| `POST /users/me/onboarding/complete` | /welcome                                              | Page    | Done; 409 sends the user to detail.next_step                                       |
| `GET /users/me/preferences`          | /account/preferences; Shell: theme                    | Page    |                                                                                    |
| `PATCH /users/me/preferences`        | /account/preferences; Shell: theme                    | Page    |                                                                                    |
