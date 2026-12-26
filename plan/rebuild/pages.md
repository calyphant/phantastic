# Pages and build order

Every page in the console, with its layout and guard, where its data comes from, and the plan that describes it. Below the index is the build order: atomic tasks, each finished with its tests before the next starts (Prime Directive). Shared pieces are in [foundations.md](./foundations.md); every route's place is in [routes.md](./routes.md).

Paths are relative to `src/routes`. `[ws]` is `[workspaceId]`, `[c]` is `[connectionId]`. "Load" is the server `load`; "Client" is what TanStack Query or a stream adds in the browser.

## Page index

### Site

The public site, for people who have not signed in (`src/routes/(site)`). Its copy comes from `plan/marketing/usp-candidates.md`. A link to a page that does not exist yet is not shown (`pageExists`), so sign-in, sign-up and each domain's "More on" link appear in the change that adds their page.

| Page                        | Guard | Load                                 | Client | Plan                                                                                                         |
| --------------------------- | ----- | ------------------------------------ | ------ | ------------------------------------------------------------------------------------------------------------ |
| `/`                         | none  | none                                 | none   | [usp-candidates.md](../marketing/usp-candidates.md)                                                          |
| `/product`                  | none  | none                                 | none   | Every domain, in the home page's chapters                                                                    |
| `/product/[domain]` (eight) | none  | universal: 404 for an unknown domain | none   | One scroll page per domain, its picked points (usp-candidates.md, "Picked")                                  |
| `/pricing`                  | none  | none                                 | none   | Static price list (`#lib/features/site/pricing.ts`) until the backend is live; prices from the previous site |
| `/privacy`                  | none  | none                                 | none   | Ported from the old site; cookies section corrected (Nov 2026)                                               |
| `/terms`                    | none  | none                                 | none   | Ported from the old site                                                                                     |

### Public

| Page                                    | Guard      | Load                                | Client                | Plan                           |
| --------------------------------------- | ---------- | ----------------------------------- | --------------------- | ------------------------------ |
| `/login`                                | signed out | none                                | `/api/session/login`  | [account.md](./account.md)     |
| `/register`                             | signed out | none                                | `POST /auth/register` | [account.md](./account.md)     |
| `/verify-email`                         | none       | none                                | verify, resend        | [account.md](./account.md)     |
| `/forgot-password`, `/reset-password`   | none       | none                                | forgot, reset         | [account.md](./account.md)     |
| `/change-email/confirm`                 | none       | none                                | confirm on click      | [account.md](./account.md)     |
| `/invite/[token]`                       | none       | none                                | accept when signed in | [workspace.md](./workspace.md) |
| `/share/[token]`                        | none       | redeem through `/api/session/share` | none                  | [workspace.md](./workspace.md) |
| `/account-recovery/email-change/cancel` | none       | none                                | cancel on click       | [support.md](./support.md)     |
| `/account-recovery/email-change/apply`  | none       | none                                | apply-now on click    | [support.md](./support.md)     |

### Account

| Page                   | Guard   | Load                                     | Client                                | Plan                           |
| ---------------------- | ------- | ---------------------------------------- | ------------------------------------- | ------------------------------ |
| `/welcome`             | account | `GET /users/me/onboarding`               | name, avatar, Done                    | [account.md](./account.md)     |
| `/workspaces`          | account | `GET /teams/workspaces`, workspace slots | create, enter                         | [workspace.md](./workspace.md) |
| `/notifications`       | account | first page of notifications              | tabs, paging, read, pin, archive      | [account.md](./account.md)     |
| `/account/profile`     | account | `GET /users/me`, avatar options          | update, avatar                        | [account.md](./account.md)     |
| `/account/security`    | account | `GET /users/me`                          | password, email, sign out all, delete | [account.md](./account.md)     |
| `/account/preferences` | account | `GET /users/me/preferences`              | update                                | [account.md](./account.md)     |
| `/account/api-keys`    | account | `GET /users/me/api-keys`                 | revoke                                | [account.md](./account.md)     |
| `/account/billing/*`   | account | personal billing reads                   | checkout, return                      | [billing.md](./billing.md)     |

### Workspace (`/w/[ws]`)

| Page                                       | Guard                  | Load                                  | Client                                                | Plan                               |
| ------------------------------------------ | ---------------------- | ------------------------------------- | ----------------------------------------------------- | ---------------------------------- |
| `/w/[ws]` (board)                          | member or guest        | `GET /connections/summary`, limits    | cards refetched on socket events                      | [workspace.md](./workspace.md)     |
| `/w/[ws]/connections`                      | member or guest        | `GET /connections`                    | filter, ping                                          | [connections.md](./connections.md) |
| `/w/[ws]/connections/new`                  | editor                 | security policy, limits               | test, create                                          | [connections.md](./connections.md) |
| `/w/[ws]/members`                          | member or guest        | members, invites (admin)              | invite, role, remove, resend, revoke, transfer        | [workspace.md](./workspace.md)     |
| `/w/[ws]/share-links`                      | admin                  | share links                           | create, revoke                                        | [workspace.md](./workspace.md)     |
| `/w/[ws]/audit`                            | admin                  | first page of `GET /audit`            | filters, paging                                       | [workspace.md](./workspace.md)     |
| `/w/[ws]/settings/general`                 | member (edits by role) | workspace, default schema, subdomain  | rename, subdomain once, default schema, leave, delete | [workspace.md](./workspace.md)     |
| `/w/[ws]/settings/security`                | owner                  | security policy, CA bundle            | toggles, upload                                       | [workspace.md](./workspace.md)     |
| `/w/[ws]/settings/api-keys`                | member                 | this workspace's keys                 | create (secret once), revoke                          | [account.md](./account.md)         |
| `/w/[ws]/settings/environments`            | member (edits admin)   | environments                          | create, edit, delete, policy link                     | [migrations.md](./migrations.md)   |
| `/w/[ws]/settings/backup-storage`          | admin                  | storage config and summary            | set, rotate, disable, limit                           | [backups.md](./backups.md)         |
| `/w/[ws]/settings/support-access`          | admin                  | `GET /workspaces/{id}/support-access` | revoke                                                | [support.md](./support.md)         |
| `/w/[ws]/settings/billing`                 | admin                  | subscription, invoices, credits       | cancel, payment methods                               | [billing.md](./billing.md)         |
| `/w/[ws]/settings/billing/plans`           | admin                  | plans, limits                         | choose plan                                           | [billing.md](./billing.md)         |
| `/w/[ws]/settings/billing/ai-credits`      | admin                  | credit balance and history            | buy credits                                           | [billing.md](./billing.md)         |
| `/w/[ws]/settings/billing/checkout`        | admin                  | product and price                     | start checkout                                        | [billing.md](./billing.md)         |
| `/w/[ws]/settings/billing/checkout/return` | admin                  | purchase intent                       | bounded check until settled                           | [billing.md](./billing.md)         |

### Connection (`/w/[ws]/c/[c]`)

Every connection page has the AI panel and the connection banners (read-only, baseline, drift, pending changes).

| Page                                    | Guard           | Load                                      | Client                                                          | Plan                                 |
| --------------------------------------- | --------------- | ----------------------------------------- | --------------------------------------------------------------- | ------------------------------------ |
| `/c/[c]` (Overview)                     | member or guest | connection, monitoring summary            | ping, refresh, lifecycle events                                 | [connections.md](./connections.md)   |
| `/c/[c]/settings`                       | admin           | connection                                | edit, TLS, CA, re-onboard, delete                               | [connections.md](./connections.md)   |
| `/c/[c]/tables`                         | member or guest | `GET /tables/{id}` for the chosen schema  | schema dropdown                                                 | [spreadsheet.md](./spreadsheet.md)   |
| `/c/[c]/tables/[schema]/[table]`        | member or guest | table metadata, first page of rows        | grid, row panel, locks, bulk, export, Structure panel           | [spreadsheet.md](./spreadsheet.md)   |
| `/c/[c]/tables/import`                  | editor          | schemas, limits                           | worker parse, init, chunks, complete                            | [import.md](./import.md)             |
| `/c/[c]/schema/[schema]`                | member or guest | object list                               | diagram, access matrix, projected                               | [schema.md](./schema.md)             |
| `/c/[c]/schema/[schema]/tables/[table]` | member or guest | table detail                              | tabs, schema-change flow                                        | [schema.md](./schema.md)             |
| `/c/[c]/schema/[schema]/types`          | member or guest | enums                                     | schema-change flow                                              | [schema.md](./schema.md)             |
| `/c/[c]/schema/[schema]/sequences`      | member or guest | sequences                                 | schema-change flow                                              | [schema.md](./schema.md)             |
| `/c/[c]/extensions`                     | member or guest | installed and available                   | enable and remove through the flow                              | [extensions.md](./extensions.md)     |
| `/c/[c]/schema/[schema]/compare`        | member or guest | connections list                          | live diff, diff jobs (bounded), save as migration (editor)      | [schema.md](./schema.md)             |
| `/c/[c]/query`                          | member or guest | saved queries, history                    | run, stream (SSE), explain, confirm token, chart                | [query-and-ai.md](./query-and-ai.md) |
| `/c/[c]/migrations`                     | viewer or guest | timeline, apply status, policy            | apply, rollback, socket lifecycle                               | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/[migrationId]`       | viewer or guest | migration, approvals, conflicts           | apply, approve, resolve, export                                 | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/new`                 | editor          | policy                                    | SQL editor, classify, register                                  | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/approvals`           | viewer or guest | pending approvals                         | approve, reject                                                 | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/activity`            | viewer or guest | event log; deliveries (admin)             | verify, retention, retry, dead-letter (admin)                   | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/branches`            | viewer or guest | branches                                  | create, merge, delete                                           | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/branches/compare`    | viewer or guest | both branches                             | rebase, merge (admin)                                           | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/governance`          | viewer or guest | policy, windows; log, diagnostics (admin) | edit policy (owner), windows (admin)                            | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/promote/[runId]`     | viewer or guest | run                                       | follow, approve steps                                           | [migrations.md](./migrations.md)     |
| `/c/[c]/migrations/revert`              | viewer or guest | rewind and rollback-to options            | simulate, run                                                   | [migrations.md](./migrations.md)     |
| `/c/[c]/backups`                        | member or guest | backups, schedule, open restore sessions  | create, delete, download, drill, backup drawer, socket progress | [backups.md](./backups.md)           |
| `/c/[c]/backups/[backupId]/restore`     | editor          | backup, restore session from `?session=`  | the restore wizard                                              | [backups.md](./backups.md)           |
| `/c/[c]/monitoring`                     | member or guest | overview                                  | metrics tabs, findings, recommendations                         | [monitoring.md](./monitoring.md)     |

### Admin (`/admin`, superadmin)

The full tree and its reasoning are in [admin.md](./admin.md). Detail tabs are real URLs.

| Page                                                           | Load                                        | Client                                                      | Plan                       |
| -------------------------------------------------------------- | ------------------------------------------- | ----------------------------------------------------------- | -------------------------- |
| `/admin` (Overview)                                            | queues, stats, failing checks               | Go to id                                                    | [admin.md](./admin.md)     |
| `/admin/people/users`, `.../temporary`                         | user search; demo users                     | bulk ban; create, delete demo users                         | [admin.md](./admin.md)     |
| `/admin/people/users/[userId]` and its tabs                    | user detail; keys, limits, recovery, export | ban, verify, impersonate, Start recovery, delete            | [admin.md](./admin.md)     |
| `/admin/tenants/workspaces`, `/[workspaceId]` and its tabs     | finder (needs an owner); detail with owner  | transfer, Restore owner, subdomain, credits, cancel, delete | [admin.md](./admin.md)     |
| `/admin/tenants/connections`, `/[connectionId]`                | finder; detail; its migrations              | release lock, delete                                        | [admin.md](./admin.md)     |
| `/admin/tenants/migrations`, `/[migrationId]`                  | finder; record                              | mark rolled back, force apply                               | [admin.md](./admin.md)     |
| `/admin/support/access`, `/new`, `/[grantId]`                  | my requests; one request                    | file, enter code                                            | [support.md](./support.md) |
| `/admin/support/session` and its pages (own layout)            | session (support cookie)                    | two fix actions, end                                        | [support.md](./support.md) |
| `/admin/support/recovery`, `/[caseId]` and its tabs            | queues; case with latest change             | verify, actions, approve, close                             | [support.md](./support.md) |
| `/admin/billing/invoices`, `/payments`, `/rollout` and details | lists and details                           | refund, rollout edits                                       | [admin.md](./admin.md)     |
| `/admin/platform/health`, `/[checkId]`                         | diagnostics                                 | re-run                                                      | [admin.md](./admin.md)     |
| `/admin/platform/flags`, `/settings`, `/extensions`            | flags, settings                             | set, recalculate                                            | [admin.md](./admin.md)     |
| `/admin/audit`                                                 | platform audit                              | filters                                                     | [admin.md](./admin.md)     |

## Folders without a page

A path segment that is only a folder redirects instead of showing an empty page:

| Path                                                      | Redirects to                                                             |
| --------------------------------------------------------- | ------------------------------------------------------------------------ |
| `/account`                                                | `/account/profile`                                                       |
| `/w`                                                      | `/workspaces`                                                            |
| `/w/[ws]/settings`                                        | `/w/[ws]/settings/general`                                               |
| `/w/[ws]/c`                                               | `/w/[ws]/connections`                                                    |
| `/c/[c]/schema`                                           | `/c/[c]/schema/[schema]` for the workspace default schema, else `public` |
| `/c/[c]/tables/[schema]`                                  | `/c/[c]/tables?schema=[schema]`                                          |
| `/c/[c]/backups/[backupId]`                               | `/c/[c]/backups?backup=[backupId]` (the backup drawer)                   |
| `/change-email`, `/invite`, `/share`, `/account-recovery` | `/login`                                                                 |

## Build order

Each task is one change that ends with its checks green (`pnpm check`, `pnpm lint`, `pnpm test:unit`, and e2e where a page is touched). "Done when" names the test that proves it. Areas build on the foundations; inside an area, reads come before writes and writes before flows.

### Phase 0: foundations

| #    | Task                                                                                                                          | Done when                                                                                            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 0.1  | Add the missing shadcn primitives (F11)                                                                                       | Each renders in a browser test with axe clean                                                        |
| 0.2  | `src/lib/testing/api`: msw handlers and fixtures from generated types; socket and SSE fakes                                   | A sample handler type-checks against the generated response and a test uses each fake                |
| 0.3  | `src/lib/domain/format` and `src/lib/domain/values` (F10)                                                                     | Round-trip tests for every Postgres encoding and formatter edge (time zones, NaN, big numbers)       |
| 0.4  | `src/lib/domain/access` with the action table and blockers (F2)                                                               | Table tests per role, guest, impersonation, read-only and unknown (fails closed)                     |
| 0.5  | Error adapter and per-area message maps (F4)                                                                                  | Tests for every status row, `Retry-After`, 413 without envelope, field placement                     |
| 0.6  | Query client, key builders and seeding helpers (F3)                                                                           | Test that every key starts with the scope; a guard test fails on a key without it                    |
| 0.7  | SSE reader (F6)                                                                                                               | Tests for events, error after 200, abort, and a torn stream                                          |
| 0.8  | Bounded poll (F7)                                                                                                             | Tests for deadline, hidden-tab pause, teardown and the timeout state                                 |
| 0.9  | Workspace socket client with dispatch, filter, invalidation map, kill events (F5)                                             | Fake-socket tests for each close code, backoff, duplicate subscribers, teardown, debouncing          |
| 0.10 | Composite components: `AsyncView`, `DataTable`, badges, `Countdown`, `CodeView`, `SqlEditor`, `CopySecret`, states, `Unknown` | Browser tests for each state and keyboard use; axe clean                                             |
| 0.11 | Confirm, typed confirm, confirm-token dialog, risk view (F8)                                                                  | Tests: token dropped on input change and close, never in the URL, countdown expiry                   |
| 0.12 | Schema-change flow state machine and panel (F8)                                                                               | Tests for every transition and answer row in [schema.md](./schema.md), including STALE_SCHEMA        |
| 0.13 | Value field editors (F9)                                                                                                      | Browser tests per type, including FK picker and masked columns                                       |
| 0.14 | Proxy allowlist additions and support-session scope (F12)                                                                     | Allowlist tests: allowed, refused, and support token refused outside `/support/session`              |
| 0.15 | Layouts and guards: `(public)`, `(account)`, `w/[ws]`, `c/[c]`, `admin` (F1, F13)                                             | Guard tests per layout; e2e: redirects for signed out, non-member, missing connection, non-staff 404 |
| 0.16 | Shell: sidebars, rail, drawer, header, switchers, banner region, toasts, slide-in panel, theme                                | E2E at desktop, tablet and phone widths; sidebar swaps on entering a connection; axe clean           |

### Phase 1: account and entry

Sliced and built in [phase-1.md](./phase-1.md): 1.1 in `bf4a3d2`, 1.2 to 1.5 in `849d285`. Entering a workspace from `/workspaces` closes with 2.1, which builds the workspace home it opens; the guard and shell suites were restored on the Phase 1 pages in 1.3.

| #   | Task                                                                           | Done when                                                                         |
| --- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| 1.1 | Login, register, verify email, forgot and reset password, change-email confirm | E2E for each, including the single credential-failure message (C11)               |
| 1.2 | `/welcome` and the onboarding redirect                                         | E2E: incomplete user lands on `/welcome`; 409 goes to `next_step`; Later keeps it |
| 1.3 | `/workspaces`: list, create (slot check), enter                                | E2E: create, enter, 403 removes the workspace                                     |
| 1.4 | Account profile, security, preferences, API keys                               | E2E per page; delete account needs typed confirmation                             |
| 1.5 | Notifications: bell, inbox tabs, paging, actions                               | Tests for paging headers; e2e for read and archive                                |

### Phase 2: workspace

Sliced in [phase-2.md](./phase-2.md), with the decisions that settle where this plan disagreed with `openapi.json` and the API docs. Built in a59d56a ("Build the Phase 2 workspace pages"), with `pnpm routes:check` green.

| #   | Task                                                                                   | Done when                                                                                                                                                                                             |
| --- | -------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2.1 | Board with summary cards, plan usage, members, activity                                | Tests: "and N more", error never zero, refetch on socket events. Phase 1 legs: Enter from `/workspaces`, the last-used workspace after sign-in, and the guard e2e for a non-member and a malformed id |
| 2.2 | Members: roster, invite, roles, remove, transfer, leave, pending invites               | E2E per action; roles above the actor are hidden                                                                                                                                                      |
| 2.3 | Invite accept and share links with guest entry                                         | E2E: guest sees no write controls; revoked link ends the guest session                                                                                                                                |
| 2.4 | Settings: general (rename, subdomain once, default schema, delete), security, API keys | E2E; SUBDOMAIN_LOCKED shows the support message. Phase 1 leg: the account API keys page links here                                                                                                    |
| 2.5 | Audit with support entries filter                                                      | Tests for filters and paging                                                                                                                                                                          |
| 2.6 | Support access page and the active-session banner                                      | E2E: revoke ends the banner                                                                                                                                                                           |

### Phase 3: connections

Sliced in [phase-3.md](./phase-3.md), with the decisions that settle where [connections.md](./connections.md) and [routes.md](./routes.md) disagreed with `openapi.json` and the API docs, and the three backend questions they raised (36 to 38). Built in 0dad88d ("Add the Phase 3 connection foundations") and 6e56947 ("Add the connection list, new-connection form, overview and settings"), with the e2e files `connections`, `new-connection`, `overview` and `connection-settings` and `pnpm routes:check` green.

| #   | Task                                                | Done when                                                                                                                                                                                             |
| --- | --------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 3.1 | Connection list and cards                           | Tests for status badges and "Needs attention" filter. Phase 1 legs: the guard e2e for a missing connection, the shell's connection sidebar and bottom-sheet panel, and the `/welcome` connection step |
| 3.2 | New connection: form, TLS errors, test, create      | E2E for each TLS code row in [connections.md](./connections.md)                                                                                                                                       |
| 3.3 | Overview with lifecycle, baseline banner and events | Fake-socket test: `connection_lifecycle_changed` turns the banner off                                                                                                                                 |
| 3.4 | Connection settings                                 | E2E: re-onboard needs reason and typed confirm                                                                                                                                                        |

### Phase 4: tables and spreadsheet

Sliced in [phase-4.md](./phase-4.md), with the decisions that settle where [spreadsheet.md](./spreadsheet.md) and [routes.md](./routes.md) disagreed with `openapi.json` and the API docs, and the backend questions they raised (39 to 45), all answered by bb9a2e7 and 5b2b195. Phase 0's 0.13 (value field editors) was never built and lands here as phase-4.md tasks 29 to 38, because the row panel is its first user. The Structure panel and the structural column-menu items move to 5.3 and 5.4, so the structure tabs are built once (phase-4.md D19).

| #   | Task                                                           | Done when                                                                                      |
| --- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 4.1 | Tables list with the schema dropdown                           | Tests: default schema, else `public`                                                           |
| 4.2 | Grid read: virtualised rows, paging, sort, filter, grid states | Browser tests with 100k-row fixture stay bounded (C28)                                         |
| 4.3 | Row panel: edit and new row with field editors and validation  | Tests per error family landing on fields (CHECK, FK, NOT NULL, 413, 429)                       |
| 4.4 | Locks and inline cell edits                                    | Tests: lock lifecycle, `409 ROW_LOCKED`, teardown; presence matched through `lock_keys`        |
| 4.5 | Bulk edit and delete, composite keys, PK_MISMATCH refetch      | Tests for `pks` and `pk_columns` bodies                                                        |
| 4.6 | Column menu: sort, filter, hide, display column and masking    | Tests: owner and admin only, not blocked by a read-only connection; unmask needs typed confirm |
| 4.7 | Export in windows, and the guest print guard                   | E2E download of each window; a guest has no export and print is blocked                        |

### Phase 5: schema

Sliced in [phase-5.md](./phase-5.md), with the decisions that settle where [schema.md](./schema.md), [extensions.md](./extensions.md) and [routes.md](./routes.md) disagreed with `openapi.json` and the API docs, and the backend questions they raised (46 to 52). The table page moves to `/schema/[schema]/tables/[table]`, compare under the schema and extensions beside Schema, so no table or schema name can collide with a fixed page (phase-5.md D1).

| #    | Task                                                                                                                                    | Done when                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 5.1  | Schema list, live or projected view, pending banner, unknowns                                                                           | Tests for `Unknown` rendering, the banner and the projected read only while on |
| 5.2  | Diagram (elkjs in a worker, xyflow), loaded only on the Diagram view                                                                    | Browser test: layout of a fixture with cycles; keyboard focus on nodes         |
| 5.3  | Table page tabs, read side, and the Structure panel beside the grid with Open in Schema                                                 | Tests per tab; the panel and the page read one query                           |
| 5.4  | Column, index, constraint, relationship and trigger editors, and the grid column menu's rename, change type and add index               | Tests: each body matches the generated request type; flow through preview      |
| 5.5  | Security tab: RLS, policy editor from capabilities, grants (`MAINTAIN` included) and policy roles from the roles picker, masked columns | Tests: depth and length limits; security-decreasing changes need typed confirm |
| 5.6  | New table bundle, from the Tables list and the Schema list                                                                              | Test: one request with every part                                              |
| 5.7  | Types (enums, domains, composite) and sequences                                                                                         | Tests; enum value drop shown disabled; sequence bounds past 2^53 not exact     |
| 5.8  | Access matrix                                                                                                                           | Tests for summary counts and Unknown cells                                     |
| 5.9  | Compare (connection live, SQL and backup file jobs) and save as migration                                                               | Bounded poll tests; 429 pauses the button                                      |
| 5.10 | Extensions, beside Schema                                                                                                               | Tests per [extensions.md](./extensions.md)                                     |

### Phase 6: migrations

Sliced in [phase-6.md](./phase-6.md), with the decisions that settle where [migrations.md](./migrations.md) and [routes.md](./routes.md) disagreed with `openapi.json` and the API docs, and the backend questions they raised (79 to 89). All eleven were answered on 2026-12-07 and are applied there; the new migration page's AI tab moves to 7.6 (phase-6.md D18).

| #    | Task                                                                   | Done when                                                                                                                |
| ---- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| 6.1  | Timeline read with branches, statuses and filters                      | Tests: order by `order_index`, display statuses                                                                          |
| 6.2  | Apply and rollback with the 409 mapping and socket lifecycle           | Fake-socket tests: `migration_apply_started` disables Apply everywhere                                                   |
| 6.3  | Migration detail, conflicts, resolution and split                      | Tests per conflict action                                                                                                |
| 6.4  | New migration (SQL, validate, register; AI tab in 7.6)                 | Test: unclassified SQL shown as risky (C48)                                                                              |
| 6.5  | Approvals and governance events                                        | Tests: approve, reject, expiry                                                                                           |
| 6.6  | Governance: policy, apply windows, diagnostics, drift banner and adopt | Tests: `last_scan_at: null` reads unknown; a failing scan (`consecutive_failures`, `last_error`) is never shown as clean |
| 6.7  | Branches and compare                                                   | E2E                                                                                                                      |
| 6.8  | Environments and promotion runs                                        | E2E                                                                                                                      |
| 6.9  | Revert: rollback-to and rewind with their gates                        | Tests: hidden without `rollback_to_allowed`; 409 handled                                                                 |
| 6.10 | Activity: event log and deliveries                                     | Tests                                                                                                                    |

### Phase 7: query and AI

Sliced in [phase-7.md](./phase-7.md), with the decisions settling disagreements against `openapi.json` and the API docs, and the backend questions it raised (94 to 101).

| #   | Task                                                           | Done when                                                                   |
| --- | -------------------------------------------------------------- | --------------------------------------------------------------------------- |
| 7.1 | Editor, run, results grid, error codes                         | Tests: `error_code` hints; `row_count` used                                 |
| 7.2 | Confirmation flow (409 CONFIRMATION_REQUIRED and INVALID, 503) | Tests: same SQL resent; edit drops the token; never auto-resent             |
| 7.3 | Run all rows (SSE) and cancel                                  | Fake-stream tests: error after 200, cancel with `pid`, close on leave       |
| 7.4 | Explain and explain analyze                                    | Tests: analyze goes through confirmation                                    |
| 7.5 | Saved queries, history, chart                                  | Tests                                                                       |
| 7.6 | AI panel: chat stream, sessions, actions into the shared flows | Tests: schema suggestions open the schema-change flow, never apply directly |

### Phase 8: backups, import, monitoring

| #   | Task                                                                    | Done when                                                        |
| --- | ----------------------------------------------------------------------- | ---------------------------------------------------------------- |
| 8.1 | Backups list, schedule, drawer, health, drills, socket progress         | Fake-socket tests; fallback refresh only while running           |
| 8.2 | Restore wizard with resume from `?session=` and open sessions           | Tests per state; reload resumes                                  |
| 8.3 | Backup storage settings                                                 | E2E                                                              |
| 8.4 | Import wizard: worker parse, mapping checks, chunking by rows and bytes | Tests: chunks under 1 MiB and 5000 rows; resume by accepted rows |
| 8.5 | Import failures and the schema step                                     | Tests per failure row in [import.md](./import.md)                |
| 8.6 | Monitoring overview, metrics, restricted answers                        | Tests: restricted shows the role to grant                        |
| 8.7 | Findings and recommendations with role checks                           | Tests: Run hidden below editor and on read-only                  |

### Phase 9: billing

| #   | Task                                                   | Done when                                  |
| --- | ------------------------------------------------------ | ------------------------------------------ |
| 9.1 | Plans, limits and the plan limit prompt                | Tests: every `402` shows limit and link    |
| 9.2 | Checkout and return page keyed by `purchase_intent_id` | Bounded poll tests; refresh-safe return    |
| 9.3 | Subscription, scheduled upgrades, cancel, invoices     | Tests per [billing.md](./billing.md)       |
| 9.4 | AI credits, workspace slots, personal billing          | Tests: credit totals add up from the parts |

### Phase 10: staff

| #     | Task                                                                                                                       | Done when                                                                            |
| ----- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 10.1  | Admin layout with grouped sidebar, Overview queues, Go to id, and the redirects                                            | E2E; non-staff get 404; each group folder redirects                                  |
| 10.1a | People: users, temporary users, user detail and its tabs                                                                   | E2E per tab; delete blocked for a sole owner lists the workspaces                    |
| 10.1b | Tenants: finders, workspace detail with owner, Restore owner, billing tab, filtered tabs; connection and migration details | Tests: `owner_status` banners; `restored` answer; credits answer shows the workspace |
| 10.2  | Impersonation start and stop with the read-only banner                                                                     | Tests: write controls hidden; 403 IMPERSONATION_READ_ONLY handled                    |
| 10.3  | Support requests, code entry and the session view                                                                          | Tests: token only in the cookie; `SUPPORT_SESSION_ENDED` returns to requests         |
| 10.4  | Account recovery cases, verification, actions, approval worklist                                                           | Tests: proposer never sees Approve; actions disabled after 24 hours                  |
| 10.5  | Recovery email pages                                                                                                       | E2E: no POST on load; one message for INVALID_TOKEN                                  |
| 10.6  | Billing (invoices, payments, rollout) and Platform (health, flags, settings, extensions), audit                            | E2E                                                                                  |

### Phase 11: whole-console checks

| #    | Task                                                  | Done when                                                                                                       |
| ---- | ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 11.1 | Every ledger row reachable from its page              | A test walks `routes.md` and fails on a Page, Tab, Panel or Dialog row whose page does not import its operation |
| 11.2 | Axe and keyboard pass on every page at three widths   | E2E suite green                                                                                                 |
| 11.3 | Performance budget per page (first load, grid scroll) | Recorded numbers under the budget in `performance-a11y`                                                         |
