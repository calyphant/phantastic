# Foundations

The shared pieces every page stands on. Area plans say what a page does; this file says what it is built from. Nothing here is page-specific, and no page re-implements anything listed here (C3, C38). Build order is in [pages.md](./pages.md).

## What already exists

These are built, tested, and stay as they are. New work extends them.

| Piece                    | Where                                                              | What it gives                                                                                                                                                                              |
| ------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Session and cookies      | `src/lib/server/session.ts`, `hooks.server.ts`                     | httpOnly account, workspace and guest tokens; `locals.session.client(scope)` for server `load` (C10)                                                                                       |
| Session endpoints        | `src/routes/api/session/{login,logout,refresh,share}`              | Every token-handling step, so browser code never sees a token                                                                                                                              |
| API proxy                | `src/routes/api/v1/[...path]`, `src/lib/server/proxy-allowlist.ts` | The browser's only path to the API, with the token attached and an allowlist                                                                                                               |
| Socket bridge            | `src/routes/api/ws/[workspaceId]`                                  | The workspace socket with the token attached server side; close codes pass through                                                                                                         |
| Clients                  | `src/lib/api/{client,browser,public,scope}.ts`                     | `browserClient(scope)`, `publicClient(fetch)`, `Scope` and `scopeKey` (C5)                                                                                                                 |
| Refresh                  | `src/lib/api/session-refresh.ts`, `proxy-fetch.ts`                 | One refresh across tabs under a Web Lock; `SESSION_ENDED`, `GUEST_SESSION_ENDED`, `REFRESH_REQUIRED`                                                                                       |
| Errors                   | `src/lib/api/errors.ts`                                            | `ApiError` with `status` and `code`, `fieldErrorsOf`, `nextActionsOf` (A7, A10)                                                                                                            |
| Idempotency              | `src/lib/api/idempotency.ts`                                       | One key per submission (C49)                                                                                                                                                               |
| Primitives               | `src/lib/components/ui/*`                                          | accordion, avatar, badge, breadcrumb, button, card, checkbox, dialog, dropdown-menu, form, input, label, progress, scroll-area, select, separator, skeleton, switch, table, tabs, textarea |
| Locale, Sentry scrubbing | `src/lib/locale.ts`, `src/lib/sentry-scrub.ts`                     | Paraglide locale and scrubbing of secrets and customer data before Sentry (C8, C9)                                                                                                         |

## Layers

Every feature has the same four layers (A2 to A4, C30). The folders below are the only places each kind of code lives.

| Layer     | Folder                    | Holds                                                                                       | Never                                               |
| --------- | ------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Transport | `src/lib/api`             | The generated client, the wrapper, error parsing, the SSE reader                            | UI policy, workflow decisions, retries of mutations |
| Domain    | `src/lib/domain/<area>`   | Pure rules: capability checks, blockers (A8), state machines, value encoding, derived state | Fetching, Svelte, DOM                               |
| Features  | `src/lib/features/<area>` | Query and mutation hooks, rune view models (`*.svelte.ts`), feature components              | Raw `fetch`, hand-written wire types                |
| Routes    | `src/routes/**`           | Guards and `load`, page composition                                                         | Business rules; anything a second page would need   |

## F1. Shell and navigation

Desktop first, usable on phone, efficient on tablet, as decided. Navigation is Cloudflare-style: the sidebar swaps when entering a connection.

| Level      | Layout                                                | Sidebar                                                                                                                                                                                                                                                                   |
| ---------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Account    | `src/routes/(account)/+layout`                        | Workspaces, Notifications, Account (profile, security, preferences, API keys, billing)                                                                                                                                                                                    |
| Workspace  | `src/routes/w/[workspaceId]/+layout`                  | Home (board), Connections, Members, Share links, Audit, Settings                                                                                                                                                                                                          |
| Connection | `src/routes/w/[workspaceId]/c/[connectionId]/+layout` | "Back to workspace", connection switcher, Overview, Tables, Schema, Query, Migrations, Backups, Monitoring, Settings                                                                                                                                                      |
| Admin      | `src/routes/admin/+layout`                            | Overview; People (Users); Tenants (Workspaces, Connections, Migrations); Support (Access, Session, Recovery); Billing (Invoices, Payments, Rollout); Platform (Health, Flags, Settings, Extensions); Audit. The support session has its own layout that swaps the sidebar |
| Public     | `src/routes/(public)/+layout`                         | None: login, register, verification, reset, invite, share, the recovery email pages                                                                                                                                                                                       |

- **Rail**: the sidebar collapses to an icon rail (state per viewer in `localStorage`, read in try/catch). Below the tablet breakpoint it becomes a drawer opened from the header.
- **Header**: breadcrumb (workspace, connection, section, object), workspace switcher, connection switcher inside a connection, notifications bell (added with the inbox in task 1.5, so it never ships without a page behind it), account menu (theme, sign out, Admin link when `is_superadmin`).
- **Banner region**: one stacked region under the header, ordered by severity, each banner dismissible only when its cause allows it. Sources: impersonation ("Viewing as", read-only), support session active (workspace owners and admins), staff support session (admin), read-only connection, baseline required, drift detected, pending changes, plan limit reached, socket reconnecting.
- **Offline cover**: when the site cannot be reached, the whole site stops, as Canva does: after a one-second grace a cover (`OfflineOverlay`, `--z-blocking`) makes everything behind it inert, says the work is safe, checks the connection on a bounded ladder (C16) with a "Try now", and lifts on return with nothing unloaded. Meanwhile calls through `browserClient` are held (`setOfflineGate`), TanStack Query pauses (its `onlineManager` follows `#lib/features/connectivity`), page changes wait, and the workspace socket parks; on return held calls go out, paused queries and mutations resume, every query is marked stale and the ones on screen are read again, and the socket reconnects at once. A call already on the wire when the connection dropped fails as usual, because whether it arrived is unknown (C14).
- **Slide-in panel**: a docked, pushing panel on the right for row edit, structure, AI, details. On phone it becomes a bottom sheet. One panel at a time per page; opening another asks when the first has unsaved changes.
- **AI panel**: one panel on every connection page, as decided, opened from the header and kept across navigation inside the connection.
- **Theme**: follows the system (`prefers-color-scheme`), overridable in preferences; tokens only (C27).
- **Page title**: every page sets `<title>` as "Section · Object · Calyphant".

## F2. Access module

`src/lib/domain/access` decides what the viewer may do; every control asks it. Hiding is presentation only; the backend stays the gate (C7).

- **Inputs**: workspace role (`owner`, `admin`, `editor`, `viewer`), share-link guest, impersonation (read-only), connection write access (`capabilities.access`: `can_write` yes, no or unknown, its `reason`, and `can_ddl` for schema changes), connection lifecycle (`baseline_required`), plan tier and limits, `is_superadmin`.
- **Output**: `can(action, context)` returns `{ allowed: true }` or a blocker `{ code, label, message? }` (A8). A control is hidden when the viewer can never do it (guest, viewer), and shown disabled with the blocker's label when the reason is temporary (read-only connection, baseline, plan limit).
- **Actions** are named once in a table (`schema.change`, `rows.write`, `migration.apply`, `members.invite`, ...) with the minimum role and the conditions from each area plan's Roles table.
- **Unknown fails closed**: a missing role or capability blocks writes.
- **Freshness**: a workspace call refused with `403 INSUFFICIENT_ROLE`, or the socket's `member_role_changed` for the viewer, refetches the session's role and the connection (`features/access/freshness.ts`). The refusal's own message names the roles it needs from `allowed_roles`, which may have gaps, so it is read as a set and never as a rank.

## F3. Data layer

- **Server first**: each page's `+page.server.ts` or `+layout.server.ts` reads with `locals.session.client(scope)` and returns plain data.
- **TanStack Query** holds interactive state (paging, polling, mutations), seeded from `load` with `initialData` and the server's timestamp, so data is held once (C3).
- **Keys**: `[scopeKey, area, resource, ...params]`, built only by `src/lib/features/<area>/keys.ts`. The scope is always first, so leaving a workspace drops its cache.
- **Invalidation**: one map from socket events and mutations to the keys they affect (F5); pages never invalidate by hand.
- **Mutations**: one in flight per intent, the button disabled while it runs, an idempotency key where the route accepts one (C12, C49), and no blind retry (C14).

## F4. Error presentation

One adapter, `src/lib/features/errors`, turns an `ApiError` into what the user sees.

| Answer                       | Shown as                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `401`                        | Handled by the proxy and refresh; a page sees only `SESSION_ENDED`, which goes to `/login?next=` |
| `403` with a code            | The code's message and next actions (`nextActionsOf`) where the action happened                  |
| `404` on a page's own object | The page's not-found state, never a blank page                                                   |
| `409`, `410`                 | The code's message; flows that own the code (schema change, confirm token, restore) handle it    |
| `413`                        | "Too large to send in one request" (the body is not the standard envelope)                       |
| `422`                        | Field errors on the named fields (`fieldErrorsOf`); anything unplaced in a form-level alert      |
| `429`                        | Waits for `Retry-After`, shows the time left on the control, never retries a mutation by itself  |
| `5xx`, `network_error`       | "Something went wrong" with Retry for reads; mutations keep the form and its draft               |

- One code-to-message map per area under `src/lib/features/<area>/messages.ts`, written with Paraglide; codes never reach the screen raw.
- Errors a view swallows are reported to Sentry, scrubbed (C47, C8, C9).
- A `request_id` is shown in a "Details" disclosure for support.

## F5. Workspace socket client

`src/lib/features/realtime/socket.svelte.ts`, one per open workspace (C18).

- **Connect**: on workspace entry, after `refreshSession(workspace(id))`, to `/api/ws/[workspaceId]`. One instance per workspace across the layout; a second subscriber reuses it.
- **Reconnect**: close codes follow the Reconnection Strategy in `sse-pubsub-websocket.md` and `x-websocket.close_codes` in `openapi.json`. `4001`, `4003` and `1009` stop and never reconnect (`4003` ends the workspace session; `4001` and `1009` are client bugs and are reported). `4009` (connection cap) and `1008` (rate limit or too many invalid frames) back off 5, 10, 20, then 30 seconds. Any other close backs off 1, 2, 4, 8, then 30 seconds. Every wait has jitter, and every reconnect refreshes the workspace token first, so the bridge never reuses a token that expired during the wait.
- **Frames**: the types are generated from `openapi.json` (`WorkspaceServerMessage`, `WorkspaceEvent`, `WorkspaceClientFrame`, kept by the generator's `orphans` filter) and parsed with the generated `zWorkspaceServerMessage`, which drops unknown fields. A frame whose `event` is unknown does not fail: it counts, and the workspace's live keys are refetched, as the doc asks, so a newer server never breaks the console. No frame shape is written by hand (C2).
- **Heartbeat**: a server `{"type": "ping"}` is answered with `{"type": "pong"}`. The client sends nothing else. A `{"type": "error", "code": "invalid_frame"}` is reported, because it means the console sent a bad frame.
- **Dispatch**: domain events are narrowed on `event`. Governance events have their own `event` names (for example `migration_approval_approved`) and also carry `type: "governance_event"`.
- **Scope filter**: every handler checks `workspace_id` and, where present, `connection_id` against the page it serves.
- **Invalidation map**: event to query keys, debounced at least 250 ms per key (the doc's Hydration Debounce Mandate; the server's own collapse of frames with the same `event` and `entity_id` does not replace it). Examples: `schema_changed` to the schema list or table; `migration_*` to the timeline, apply status and board summary; `backup_progress` to the backup list and board summary; `connection_lifecycle_changed` to the connection, list and board summary; `workspace_updated` to the workspace.
- **Kill events**: `workspace_deleted`, `member_left` (`entity_id` is this user) and `share_link_revoked` arrive just before the server closes with `4003`. They close the socket, clear the workspace session and go to `/workspaces` with a notice.
- **Toasts**: `ui_toast` goes to the toast region.
- **Status**: connected, reconnecting (banner after 5 seconds), stopped. Pages with a fallback refresh speed it up while the socket is down.
- **Teardown**: closed on leaving the workspace and on page unload; SSR-safe (C19).

## F6. SSE reader

`src/lib/api/sse.ts` reads `text/event-stream` from a `fetch` through the proxy (query "Run all rows", AI chat).

- The wire format is in `sse-pubsub-websocket.md`, SSE Shared Conventions: each event is a `data:` line holding a JSON object with a `type` (`chunk`, `done`, `error`, and per-endpoint types such as `meta`), and lines starting with `:` are comments (the heartbeat, and the 4 KB padding on the first event) that are skipped.
- `readSse(response, stream)` names the stream (`query`, `table`, `ai`) and checks every event against that stream's published union (`QueryStreamEvent`, `TableStreamEvent`, `AiStreamEvent`, c79dc60, backend question 31), so callers get typed events. An event of an unknown `type` is skipped (a newer server); a known one that does not match is `STREAM_MALFORMED`. `done` is yielded last, so the table stream's `truncated` reaches the caller.
- A `type: "error"` event after HTTP 200 is a failure, not a success: it is thrown as `STREAM_ERROR` with the server's message. A stream that ends without `done` or `error` is torn.
- Takes an `AbortSignal`; aborting closes the reader and the stream (C15). Callers abort on page leave and tab close.
- No automatic reconnect: a broken stream is shown as broken with Retry.

## F7. Bounded polling

`src/lib/features/realtime/poll.svelte.ts` for the few places the socket does not cover (async diff jobs, fallback refreshes).

- Every poll has an interval, a deadline or attempt cap, and a visible "Still working, check again" state when it ends (C16).
- Paused while the tab is hidden; resumed on focus with one immediate read.
- Torn down on destroy; never started on the server.

## F8. Shared flows and dialogs

| Piece                | Where                                                                                                                                             | Used by                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Schema-change flow   | `src/lib/domain/schema-change` (the pure state machine and the offered modes) and `src/lib/features/schema-change` (the view model and the panel) | Schema editors, Structure panel, column menu, extensions, import, AI, monitoring, restore (see [schema.md](./schema.md)) |
| Confirm-token dialog | `src/lib/features/confirm`                                                                                                                        | Query `execute` and `explain` (409 `CONFIRMATION_REQUIRED`), schema changes (`requires_confirmation`)                    |
| Typed confirmation   | `src/lib/components/typed-confirm`                                                                                                                | Deletes, drops, transfers, refunds, approvals: the user types the name shown                                             |
| Destructive confirm  | `src/lib/components/confirm`                                                                                                                      | Every irreversible action: names the target and the consequence                                                          |
| Risk view            | `src/lib/features/risk`                                                                                                                           | `risk_level`, `risk_reasons`, SQL preview in a read-only editor; unknown risk shown as risky (C48)                       |
| Plan limit prompt    | `src/lib/features/billing/limit`                                                                                                                  | Any `402` or plan refusal: the limit, current use, and a link to plans                                                   |

A schema-change confirmation token comes only from a submit: `SchemaChangeApplyResponse` has no `confirm_token` field, and the token arrives in the `CONFIRMATION_CHALLENGE` entry of `warnings` (a union narrowed on `code`) with `expires_in_seconds`, counted from when the answer arrived. A preview's `confirm_token` never authorises an apply and is ignored ([schema.md](./schema.md)). Query confirmation keeps its own shape: `409 CONFIRMATION_REQUIRED` with the token in `detail` ([query-and-ai.md](./query-and-ai.md)).

Confirmation tokens live only in the dialog's state, are dropped when the input changes or the dialog closes, and are never stored, logged or put in a URL (C8, C41).

## F9. Forms and validation

- superforms with formsnap over the shadcn form primitives. Validation in the browser uses the generated zod schemas (`src/lib/api/generated/zod.gen.ts`, re-exported through `#lib/api/index.ts`), so lengths, patterns and enums come from `openapi.json` and are never restated by hand. The backend's `422` is the final word.
- Field editors for Postgres values (date and time with a calendar, intervals, enums as selects, foreign keys as a searchable picker using display columns, JSON with a code editor, arrays, ranges) live in `src/lib/features/values` and are shared by the row panel, import mapping and query parameters (see [spreadsheet.md](./spreadsheet.md)). `editorFor` in `src/lib/domain/values/editor-kind.ts` picks each one from the column's `ColumnInfo` (`type_kind`, `base_type`, `is_array`, the `element_*` fields), the table's foreign keys and the enums list, never from the type name alone ([phase-4.md](./phase-4.md) D24).
- Drafts that matter (row edits, SQL, migration bodies) survive navigation inside the session; leaving with unsaved changes asks first.

## F10. Formatting and values

- `src/lib/domain/format`: timestamps (relative and absolute, the viewer's zone), durations, bytes, counts, money in the invoice currency (C26).
- `src/lib/domain/values`: wire encoding for Postgres types (`bigint` and `numeric` as strings, `timestamptz` as UTC ISO, `interval` as ISO duration, `bytea` as base64, `json` as text, `{"$default": true}`), with round-trip tests. Masked values are write-only and shown as masked.

## F11. Design system pieces

Primitives still to add through shadcn: sheet (slide-in and bottom sheet), popover, tooltip, context-menu, sonner (toasts), alert, command (switchers and pickers), calendar and date picker, combobox, sidebar, hover-card, radio-group, toggle-group, pagination.

Composite components in `src/lib/components`:

| Component                              | Purpose                                                                                                                                                             |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `AsyncView`                            | Loading, empty, success, warning, blocked and error for any query (C24)                                                                                             |
| `DataTable`                            | Virtualised table with sort, filter, selection and keyboard navigation (C28)                                                                                        |
| `StatusBadge`                          | Connection, migration, backup and job states with icon and text, never colour only (C29)                                                                            |
| `RiskBadge`                            | `risk_level` with reasons on hover                                                                                                                                  |
| `Countdown`                            | Time left to an expiry (tokens, sessions, holds), from the server's timestamp or from a duration such as `expires_in_seconds`, counted from when the answer arrived |
| `CodeView`, `SqlEditor`                | CodeMirror read-only view and the SQL editor with schema completion                                                                                                 |
| `CopySecret`                           | Masked value with copy; never logged                                                                                                                                |
| `EmptyState`, `ErrorState`, `NotFound` | Consistent copy and next action                                                                                                                                     |
| `Unknown`                              | The "Unknown" cell for facts the backend could not read (C43)                                                                                                       |

## F12. Server routes and the proxy

| Addition                                      | Why                                                                                |
| --------------------------------------------- | ---------------------------------------------------------------------------------- |
| Allowlist `admin/`, `support/`, `workspaces/` | Admin pages, support and recovery routes, and the workspace support-access routes  |
| Support-session scope in the proxy            | `/support/session*` uses the support token from its own cookie and nothing else    |
| `/api/session/support` (POST, DELETE)         | Verify the code and store the support token; end the session and clear it          |
| `/api/session/impersonate` (POST, DELETE)     | Start and stop impersonation with its own cookie, leaving the staff session intact |
| `/api/session/workspace` entry                | Exists as `refresh` with `workspace_id`; the workspace layout calls it on entry    |

Public pages (recovery email links, invite, share, verification, reset) use `publicClient` or their session endpoint and need no account token.

## F13. Guards

| Layout                   | Guard                                                                                                    |
| ------------------------ | -------------------------------------------------------------------------------------------------------- |
| `(account)`              | Account session, else `/login?next=`; onboarding check sends to `/welcome` when `completed_at` is `null` |
| `w/[workspaceId]`        | Valid UUID; workspace token from refresh, else 403 to `/workspaces` with a notice; guest session allowed |
| `w/.../c/[connectionId]` | Connection read; 404 to the workspace's connections with a notice                                        |
| `admin`                  | `is_superadmin`, else 404 (the area is not revealed)                                                     |
| `admin/support/session`  | A live support cookie, else back to `/admin/support/access`                                              |

## F14. Copy and locale

All copy goes through Paraglide messages (`pnpm check:i18n`). Writing follows the `human-writing` skill: plain sentences, no jargon where a plain word exists, and no codes on screen.

## F15. Test harness

- **Unit**: Vitest node project for domain modules, browser project for components and rune modules (`*.svelte.spec.ts`).
- **API mocks**: msw handlers built from the generated types in `src/lib/testing/api`, with fixtures per area; no hand-written shapes (C2).
- **Socket and SSE fakes**: a fake socket that plays frames and close codes, and a stream builder for SSE.
- **E2E**: Playwright with a signed-in fixture through the session endpoints against the mocked API; axe on every page.
- **Guards**: tests prove each rule a foundation enforces (C35): scope in every query key, fail-closed access, poll bounds, teardown of sockets and streams.
