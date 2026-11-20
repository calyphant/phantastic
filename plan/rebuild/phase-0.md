# Phase 0 slices

Phase 0 of [pages.md](./pages.md) (tasks 0.1 to 0.16), broken into atomic tasks an agent can run one at a time. Each slice names its files and the test that closes it, and ends with `pnpm check`, `pnpm lint` and `pnpm test:unit` green (Prime Directive). The specs are in [foundations.md](./foundations.md) (F1 to F15) and, for the schema-change flow, [schema.md](./schema.md).

Ordering follows dependency, not the 0.x numbering: the test harness comes before anything that needs a mocked API, the notice cookie comes before the guards that redirect with a notice, and the proxy additions come before the admin and support guards.

## Already in place

These are built and are not sliced again: `ApiError` (it already carries `requestId` and `retryAfter`), `fieldErrorsOf`, `nextActionsOf` (`src/lib/api/errors.ts`), `idempotency.ts`, `session-refresh.ts`, `proxy-fetch.ts`, `src/lib/server/session.ts` (`COOKIES`), `proxy-allowlist.ts`, the socket bridge `src/routes/api/ws/[workspaceId]`, and the primitives in `src/lib/components/ui`. Already in `package.json`: `msw`, `svelte-sonner`, `mode-watcher`, `@tanstack/svelte-query`, `@tanstack/svelte-virtual`, the `@codemirror/*` packages, `sveltekit-superforms`, `formsnap`, `zod`, `@internationalized/date` and `@axe-core/playwright`.

## Open decisions (settle before the slice that needs them)

| #   | Decision                                                                                                                                                                                                                                                                 | Blocks |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| D1  | `openapi.json` has no socket frame types (`ui_toast` and `schema_changed` do not appear in it). C2 forbids hand-written wire shapes. Proposal: ask the backend to publish the frames in the schema; until then, parse frames with zod at one boundary file (task 34) built from `src/docs/api/sse-pubsub-websocket.md`. | 34     |
| D2  | `foundations.md` F8 puts the schema-change state machine in `src/lib/features/schema-change`, but the Layers table says state machines belong in `src/lib/domain`. Proposal: pure transitions in `src/lib/domain/schema-change`, the rune view model and panel in `src/lib/features/schema-change`, and correct F8. | 57     |
| D3  | The header's notifications bell (F1) needs the notifications API, which is task 1.5. Proposal: 0.16 ships the bell with its unread count and a link to `/notifications`, and 1.5 adds the inbox. Otherwise the bell moves to 1.5.                                         | 79     |
| D4  | Browser validation that mirrors the schema's constraints (F9) needs runtime schemas. The generator runs only `@hey-api/typescript`, `client-fetch` and `sdk`. Proposal: add the `zod` plugin (task 58).                                                                    | 58     |

## Task list: 82 slices, 8 verifications and 10 validations, 100 tasks

### Slices

#### 0.2 Test harness first (F15), since every later slice tests against it

1. **Add** `src/lib/testing/axe.ts` exporting `expectNoAxeViolations(container: Element)`, which runs `axe-core` in the Vitest browser project.
   - Gap: browser specs have no axe check, and `axe-core` reaches the project only as a transitive dependency of `@axe-core/playwright`.
   - Fix: add `axe-core` as an explicit devDependency and write the helper so that it fails the test and lists each violation's `id` and target.
   - Touches: `package.json`, `src/lib/testing/axe.ts`, `src/lib/testing/axe.svelte.spec.ts`.
   - Done when the spec fails on a button with no name and passes once it has one.
2. **Add** msw setup for both Vitest projects: `src/lib/testing/api/server.ts` (`setupServer`, node) and `src/lib/testing/api/worker.ts` (`setupWorker`, browser), both with `onUnhandledRequest: "error"`.
   - Touches: the two files above, plus `setupFiles` in the `client` and `server` projects of `vite.config.ts`.
   - Done when an unmocked request fails a test in each project.
3. **Add** the typed handler builder `handle(operation, resolver)` in `src/lib/testing/api/handlers.ts`, so the resolver's return type is the generated `*Responses` type from `#lib/api/generated/types.gen.ts` (C2).
   - Done when a `// @ts-expect-error` spec shows that a wrong field fails `pnpm check`.
4. **Add** the base fixtures in `src/lib/testing/api/fixtures/`: `users.ts` (signed-in user, superadmin, onboarding incomplete), `teams.ts` (a workspace for each role), and `connections.ts` (read-write, read-only with `capabilities.privileges.is_read_only`, and `baseline_required`). Each is typed against the generated types.
   - Done when each fixture is used by at least one later spec, which knip enforces.
5. **Add** `src/lib/testing/realtime/fake-socket.ts`: a `WebSocket` stand-in that can `open()`, `play(frame)`, `close(code, reason)` and `failHandshake()`, and records `send` calls.
   - Done when its own spec exercises each method.
6. **Add** `src/lib/testing/realtime/sse-stream.ts`: `sseResponse(events, { split?, errorAfter?, tearAfter? })`, which returns a `Response` whose `ReadableStream` can split a line across chunks, emit `event: error` after 200, or end mid-event.
   - Done when its own spec reads each variant back.

#### 0.1 Primitives (F11)

7. **Add** the overlay primitives sheet, popover, tooltip, hover-card and context-menu with `pnpm dlx shadcn-svelte@latest add`, into `src/lib/components/ui/<name>`.
   - Done when one `<name>.svelte.spec.ts` for each opens the primitive, closes it with Escape, checks that focus returns to the trigger, and passes task 1's axe check. The sheet spec covers `side="right"` and `side="bottom"`, which F1 uses for bottom sheets on phones.
8. **Add** sonner and alert primitives.
   - Done when the sonner spec shows a toast that has `role="status"` and passes axe, and the alert spec renders the default and destructive variants and passes axe.
9. **Add** the radio-group, toggle-group and pagination primitives.
   - Done when a spec for each covers arrow-key movement and the selected state, and passes axe.
10. **Add** the command and calendar primitives.
    - Done when the command spec filters by typed text and selects with Enter, and the calendar spec moves by day with the arrow keys and selects with Enter, using `@internationalized/date`.
11. **Add** `src/lib/components/combobox/Combobox.svelte` composed from popover and command. shadcn-svelte ships it as a recipe, not a registry item.
    - Props: `items`, `value` (bindable), `placeholder`, `label`, `onSearch?` for remote lists.
    - Done when the spec covers keyboard selection, the empty result, and `aria-expanded` and `aria-controls`.
12. **Add** `src/lib/components/date-picker/DatePicker.svelte` composed from popover, calendar and a text input. It takes and returns a `CalendarDate` and shows the date in the viewer's locale.
    - Done when the spec covers picking, typing, clearing and choosing again (see the archive entry `native-datetime-clear-reselect-desync.md`).
13. **Add** the sidebar primitive with `shadcn-svelte add sidebar`, including its `#lib/hooks/is-mobile.svelte.ts`.
    - Done when the spec covers expanded, collapsed and mobile drawer states, and passes axe.

#### 0.3 Formatting and values (F10)

14. **Add** `src/lib/domain/format/time.ts`: `formatAbsolute(iso, zone, locale)` and `formatRelative(iso, now, locale)`, with `Intl` taking the zone and the Paraglide locale. An invalid ISO string returns `null`, never `Invalid Date` (archive entry `raw-timestamp-rendered-without-formatting.md`).
    - Done when specs cover DST boundaries, UTC versus `Pacific/Auckland`, future and past times, and invalid input.
15. **Add** `src/lib/domain/format/quantity.ts`: `formatDuration(ms)`, `formatBytes(n)`, `formatCount(n)` (compact form above 10,000) and `formatMoney(amount, currency, locale)`.
    - Read the amount unit (major or minor) in `src/docs/api/billing.md` before writing `formatMoney`.
    - Done when specs cover 0, negative values, `NaN`, `Infinity`, values above 2^53 passed as strings, and a currency with zero decimals (JPY).
16. **Add** `src/lib/domain/values/encode.ts` with `encodeValue(pgType, input)` for `bigint` and `numeric` (string), `timestamptz` (UTC ISO), `interval` (ISO duration), `bytea` (base64), `json` and `jsonb` (text), arrays, and the `{"$default": true}` sentinel.
    - An input it cannot encode returns `{ ok: false, reason }`; it never throws.
17. **Add** `src/lib/domain/values/decode.ts` with `decodeValue(pgType, wire)`, its inverse. A masked column decodes to `{ masked: true }`, which no editor can read back as a value.
18. **Add** `src/lib/domain/values/values.spec.ts`: round-trip tests so that `decode(encode(x)) === x` for every type in tasks 16 and 17. It covers `numeric` precision past `Number`, negative intervals, a leap second, an empty `bytea`, nested arrays, and NULL versus `$default`.

#### 0.4 Access (F2)

19. **Add** `src/lib/domain/access/actions.ts`: the action table (`schema.change`, `rows.write`, `migration.apply`, `members.invite`, and the others). Each row has a minimum role and conditions, copied from the Roles table in every area plan, and cites the plan's file next to the row.
20. **Add** `src/lib/domain/access/can.ts`: `can(action, ctx)` returns `{ allowed: true }` or `{ allowed: false, blocker: { code, label, message? }, presentation: "hidden" | "disabled" }` (A8).
    - Guest and role refusals return `hidden`. Read-only, baseline and plan-limit refusals return `disabled`.
    - A missing role or capability blocks every write (fails closed).
21. **Add** `src/lib/domain/access/can.spec.ts`: a table test of every action against owner, admin, editor, viewer, guest, impersonation, a read-only connection, `baseline_required`, plan limit reached, and an unknown role.

#### 0.6 Query client and keys (F3), before errors so that the error adapter can refetch

22. **Add** `src/lib/features/query/client.ts`: `createQueryClient()`, created once per page load in the root layout (never at module scope on the server, C19). Defaults: `mutations.retry: 0` (C14), and read retries skip 4xx answers.
23. **Add** `src/lib/features/query/keys.ts`: `scopedKey(scope, area, resource, ...params)`, typed so that the first element is always `scopeKey(scope)`. Area `keys.ts` files may only build keys with it.
24. **Add** `src/lib/features/query/seed.ts`: `seedFromLoad(data, serverTime)`, which sets `initialData` and `initialDataUpdatedAt` from the server's timestamp so that data is held once (C3).
25. **Add** `src/lib/features/query/intent-mutation.svelte.ts`: `createIntentMutation(fn, { idempotent })`. It allows one flight per intent, exposes `pending` for disabling the button, creates one idempotency key per submission (`#lib/api/idempotency.ts`, C49), and never retries.
26. **Add** `src/lib/features/query/keys.guard.spec.ts`: a node test that scans `src/lib/features/**/*.ts` and fails on any `queryKey:` that is not built with `scopedKey` or an area `keys.ts`.
27. **Add** `src/lib/features/access/freshness.ts`: when a 403 says that the role changed, invalidate the session role and connection keys of the current scope.
    - Read the 403 code in `src/docs/api/teams.md` first. If the doc names no such code, record it in `backend-questions.md` and stop.

#### 0.5 Errors (F4)

28. **Add** `src/lib/features/errors/present.ts`: `presentError(err, messages)` turns an `ApiError` into one of these: `session-ended`, `forbidden` (message and `nextActionsOf`), `not-found`, `conflict`, `too-large`, `fields` (placed with `fieldErrorsOf`, the rest form-level), `rate-limited` (`retryAfter`), or `failed` (retry for reads, keep the draft for mutations). The kinds match the rows of the F4 table.
29. **Add** `src/lib/features/errors/messages.ts`: the common code-to-message map in Paraglide (`messages/*.json`) and the `AreaMessages` type that each area's `messages.ts` implements. Area maps are written in their own phases.
30. **Add** `src/lib/features/errors/report.ts`: `reportSwallowed(err, context)` sends errors a view swallows to Sentry through `sentry-scrub.ts` (C47, C8, C9).
31. **Add** `src/lib/features/errors/present.spec.ts`: one case per F4 row, `Retry-After` given in seconds, a 413 without the envelope, a 422 with one placed field and one unplaced field, and an unknown code that falls back to the common message and never shows the raw code.

#### 0.7 SSE reader (F6)

32. **Add** `src/lib/api/sse.ts`: `readSse(response, signal)` returns an `AsyncIterable` of `{ event, data }`.
    - It parses `event:` and `data:` across chunk boundaries, and turns an `error` event after 200 into a thrown `ApiError`.
    - On abort it cancels the reader (C15; archive entry `unguarded-abort-signal-plumbing.md`). It never reconnects.
    - Export it from `#lib/api/index.ts`.
33. **Add** `src/lib/api/sse.spec.ts` using task 6: multi-line `data`, a split line, error after 200, abort mid-stream (the reader is released), and a torn stream (it fails, it does not hang).

#### 0.9 Workspace socket (F5)

34. **Add** `src/lib/api/realtime-frames.ts` (decision D1): zod schemas for every frame type in `src/docs/api/sse-pubsub-websocket.md`, and `parseFrame(raw)`, which returns a typed frame or `{ unknown: type }`. This is the only file that holds frame shapes.
35. **Add** `src/lib/features/realtime/socket.svelte.ts`: `WorkspaceSocket`.
    - It connects to `/api/ws/[workspaceId]` after `refreshSession(workspace(id))`.
    - Backoff is 1, 2, 4 and 8 seconds, then a 30-second cap, each with jitter, and it refreshes before reconnecting after a failed handshake.
    - Close codes: 4003 ends the session, 4009 refreshes and reconnects, 1008 stops and reports.
    - `status` is a `$state` of `connected`, `reconnecting` or `stopped`, with a `reconnectingSince` timestamp for the 5-second banner.
    - It does nothing on the server (C19; archive entry `svelte-ondestroy-runs-during-ssr.md`).
36. **Add** `src/lib/features/realtime/registry.svelte.ts`: `acquireSocket(workspaceId)` and `release()`, reference-counted, so that a second subscriber reuses the first socket and the last release closes it (C18).
37. **Add** `src/lib/features/realtime/dispatch.ts`: `subscribe(type, { workspaceId, connectionId? }, handler)`. Every handler drops frames whose `workspace_id` or `connection_id` does not match, the same handler is never registered twice, and unknown types are counted and ignored.
38. **Add** `src/lib/features/realtime/invalidation.ts`: the event-to-keys map from F5. Keys are built with the area `keys.ts` builders and debounced for at least 250 ms per key. Pages never invalidate by hand.
39. **Add** kill-event handling in `socket.svelte.ts`: `workspace_deleted`, `member_left` for this user, and `share_link_revoked` close the socket, call `DELETE` on the workspace session through `/api/session`, and go to `/workspaces` with a notice (task 63). `ui_toast` goes to the toaster through `toast()`.
40. **Add** `src/lib/features/realtime/socket.svelte.spec.ts` using task 5: each close code, the backoff sequence with a seeded jitter, the reconnecting status after 5 seconds, duplicate subscribers, cross-workspace frames dropped, debouncing (three events, one invalidation), teardown on release, and no socket on the server.

#### 0.8 Bounded polling (F7)

41. **Add** `src/lib/features/realtime/poll.svelte.ts`: `createPoll(read, { intervalMs, deadlineMs | maxAttempts })` with `state` of `running`, `done` or `gave-up` (C16).
    - It pauses while `document.hidden` and makes one immediate read on `visibilitychange` back to visible.
    - It aborts the in-flight read on destroy and never starts on the server.
42. **Add** `src/lib/features/realtime/poll.svelte.spec.ts` with fake timers: the deadline reached, the attempt cap reached, a pause while hidden with no reads, a resume with one read, and teardown that cancels the timer and aborts the read.

#### 0.10 Composite components (F11)

43. **Add** `src/lib/components/states/{EmptyState,ErrorState,NotFound,Unknown}.svelte`.
    - `ErrorState` takes the output of `presentError` and shows the `requestId` in a "Details" disclosure (F4).
    - `Unknown` renders the "Unknown" cell with a tooltip (C43).
44. **Add** `src/lib/components/async-view/AsyncView.svelte`, which takes a query result and snippets for `loading`, `empty`, `success`, `warning`, `blocked` and `error` (C24). The defaults come from task 43, and `blocked` renders an access blocker.
45. **Add** `src/lib/components/badges/StatusBadge.svelte`, with icon and text for every connection, migration, backup and job state listed in the generated enums. It never relies on colour alone (C29), and an unlisted state renders `Unknown`.
46. **Add** `src/lib/components/badges/RiskBadge.svelte`, which shows `risk_level` with `risk_reasons` in a hover-card. A missing or unknown level renders as risky (C48).
47. **Add** `src/lib/components/countdown/Countdown.svelte`, which counts down from the server's `expires_at` and `serverNow` (clock skew corrected), announces through `aria-live="polite"` once a minute, and calls `onExpire` exactly once.
48. **Add** `src/lib/components/copy-secret/CopySecret.svelte`: masked by default, with reveal and copy. The value is never logged, never put in `title` or `aria-label`, and never sent to Sentry.
49. **Add** `src/lib/components/code/CodeView.svelte`: a read-only CodeMirror view with SQL highlighting and a theme that follows the colour tokens. The view is created in `$effect` and destroyed in its cleanup.
50. **Add** `src/lib/components/code/SqlEditor.svelte`: an editable CodeMirror editor with `@codemirror/lang-sql` completion from a `schema` prop and a bindable `value`. The binding must not loop (archive entry `svelte5-competing-effects-revert-bindable-state.md`).
51. **Add** `src/lib/components/data-table/DataTable.svelte`: virtualised with `@tanstack/svelte-virtual`, with sort and filter callbacks (driven by the server), row selection, and grid keyboard navigation (arrow keys, Home, End, Page Up and Page Down, `aria-rowcount`) (C28).
    - Keyed `each` uses a caller-supplied `rowKey` (archive entry `keyed-each-duplicate-key-from-api-data.md`).
    - Headers are sticky (archive entry `sticky-headers-see-through-gaps-and-collision.md`).

#### 0.11 Confirmations and risk (F8)

52. **Add** `src/lib/components/confirm/ConfirmDialog.svelte`, which names the target and the consequence, puts the destructive button last, and focuses Cancel first.
53. **Add** `src/lib/components/typed-confirm/TypedConfirmDialog.svelte`, whose confirm button is enabled only when the input equals `expected` exactly, with no trimming and no case folding.
54. **Add** `src/lib/features/confirm/confirm-token.svelte.ts` and `ConfirmTokenDialog.svelte`.
    - The token is held only in the dialog's `$state` and cleared on input change, on close, and when the `Countdown` from task 47 expires.
    - It is never put in a URL, in storage or in a log (C8, C41). It resends the same body with `confirmed: true` and the token.
55. **Add** `src/lib/features/risk/RiskView.svelte`, which shows `risk_level`, `risk_reasons` and the SQL in `CodeView`. An unclassified risk is shown as risky (C48).
56. **Add** `src/lib/features/billing/limit/PlanLimitPrompt.svelte` and `isPlanLimit(err)`. On a 402 or a plan refusal it shows the limit, the current use, and a link to the plans.

#### 0.12 Schema-change flow (F8, schema.md)

57. **Add** `src/lib/domain/schema-change/machine.ts` (decision D2), a pure `transition(state, event)` with the states `draft`, `previewing`, `previewed`, `submitting`, `applied`, `pending`, `needs_confirmation`, `blocked`, `failed` and `stale`.
    - An edit after a preview discards the preview and the token.
    - `STALE_SCHEMA` leads to `stale`, then a re-preview.
    - `MIGRATION_REGISTRATION_REQUIRED` resubmits with `apply_mode: "pending"`.
    - `save_as_migration` is never part of any body (CLAUDE.md).
58. **Add** the `zod` plugin to `openapi-ts.config.ts` (decision D4) and run `pnpm api:generate`, which writes the zod schemas under `src/lib/api/generated`. Re-export the ones forms need through `#lib/api/index.ts`.
59. **Add** `src/lib/domain/schema-change/apply-modes.ts`: `offeredModes(preview, policy)` turns `risk_level`, `next_actions` and `review_required_risk_levels` into the modes on offer.
    - When the risk level is listed in `review_required_risk_levels`, `now` and `background` are dropped and `review_required` is offered.
    - `queued` is never offered, and `pending` is labelled "Save for later".
60. **Add** `src/lib/features/schema-change/flow.svelte.ts`, a rune view model that drives the machine.
    - The preview sends `dry_run: true`. The submit sends `dry_run: false`, `apply_mode` and `base_schema_epoch`.
    - There is one flight at a time with an `AbortController` that is aborted when the panel closes (archive entry `modal-close-aborts-embedded-async-flight.md`).
    - The flow is disabled before any request when `can("schema.change")` refuses.
61. **Add** `src/lib/features/schema-change/SchemaChangePanel.svelte`, which renders the preview fields exactly as returned, the mode choice, `ConfirmTokenDialog` (with typed confirmation for destructive changes), the `READ_ONLY_CONNECTION` details, `ENUM_VALUE_DROP_UNSUPPORTED` and field errors.
62. **Add** `src/lib/domain/schema-change/machine.spec.ts` and `src/lib/features/schema-change/flow.svelte.spec.ts`: every transition, and one msw case for each row of the Answer table in schema.md.

#### 0.15 prerequisite: notices

63. **Add** `src/lib/server/notice.ts`: `setNotice(cookies, code)` and `takeNotice(cookies)`, a one-shot httpOnly cookie that carries a notice code (never free text) across a redirect. The root `+layout.server.ts` returns it and the shell shows it as a toast.

#### 0.14 Proxy and session endpoints (F12)

64. **Add** the `support` and `impersonate` cookies to `COOKIES` in `src/lib/server/session.ts`, with `locals.session.supportClient()`. Sign-out clears both through the shared cookie prefix.
65. **Add** `/^admin\//`, `/^support\//` and `/^workspaces\//` to `ALLOWED` in `src/lib/server/proxy-allowlist.ts`.
66. **Restrict** the proxy in `src/routes/api/v1/[...path]/+server.ts` so that `support/session*` uses only the support cookie's token and is refused without it, and the support token is never attached to any other path.
67. **Add** `src/routes/api/session/support/+server.ts`. `POST` verifies the code against the backend and sets the support cookie. `DELETE` ends the session on the backend and clears the cookie. Neither returns the token.
68. **Add** `src/routes/api/session/impersonate/+server.ts`. `POST` starts impersonation into its own cookie and leaves the staff session's cookies untouched. `DELETE` stops impersonation and clears only that cookie.

#### 0.15 Layouts and guards (F1, F13)

69. **Add** `src/routes/(public)/+layout.svelte`, a bare layout with no sidebar.
70. **Add** `src/routes/(account)/+layout.server.ts`. Without an account session it redirects to `/login?next=` with the path only (no origin, which prevents an open redirect). When `completed_at === null` it redirects to `/welcome`.
71. **Add** `src/routes/w/[workspaceId]/+layout.server.ts`. It rejects an invalid UUID with a 404, gets the workspace token through the refresh, turns a 403 into a redirect to `/workspaces` with a notice (task 63), and lets a guest session in.
72. **Add** `src/routes/w/[workspaceId]/c/[connectionId]/+layout.server.ts`. It reads the connection, and a 404 redirects to `/w/[ws]/connections` with a notice.
73. **Add** `src/routes/admin/+layout.server.ts`, which returns `error(404)` unless `is_superadmin`, and `src/routes/admin/support/session/+layout.server.ts`, which redirects to `/admin/support/access` when there is no live support cookie.

#### 0.16 Shell (F1)

74. **Add** `src/lib/features/shell/nav.ts`: the sidebar entries for each level (account, workspace, connection, admin, support session), with access actions so that hidden entries come from `can()`.
75. **Add** `src/lib/features/shell/AppSidebar.svelte`, built on task 13.
    - The rail state is kept per viewer in `localStorage`, read and written inside try/catch.
    - Below the tablet breakpoint it becomes a drawer opened from the header (archive entry `hidden-breakpoint-element-skipped-by-sibling-list.md`).
76. **Add** `src/lib/features/shell/Header.svelte`.
    - It holds the breadcrumb, the workspace switcher (command), the connection switcher inside a connection, and the account menu (theme, sign out, and Admin when `is_superadmin`).
    - Every link goes to a page that exists (archive entry `nav-links-to-pages-that-do-not-exist.md`).
77. **Add** `src/lib/features/shell/banners.svelte.ts` and `BannerRegion.svelte`: one stack ordered by the severity list in F1. Each source registers a banner with `dismissible` set by its cause, and the socket's `reconnecting` banner appears after 5 seconds.
78. **Add** `src/lib/features/shell/SlidePanelHost.svelte`: one docked panel at a time that pushes the page. Opening a second panel while the first has unsaved changes asks before replacing it. On phones it is a bottom sheet (task 7).
79. **Add** the notifications bell to `Header.svelte` (decision D3).
80. **Add** theme handling with `mode-watcher` in the root layout. It follows the system by default and is overridden by the preference. Pages use tokens only (C27).
81. **Add** `src/lib/features/shell/title.ts`: `pageTitle(...parts)` returns "Section · Object · Calyphant", and every layout added in tasks 69 to 73 uses it.
82. **Add** the `<Toaster>` mount and the workspace socket wiring to the workspace layout. The socket is acquired on entry, released on leave, and closed on `pagehide`.

### Verification tasks

83. **Verify** that the proxy's new prefixes (task 65) still refuse traversal and that `auth/` and `internal/` stay unreachable.
    - Check: `isAllowed("admin/../auth/login", ...)` is false and `isAllowed("internal/x", ...)` is false.
    - Method: read `proxy-allowlist.ts` and trace `isAllowed`.
84. **Verify** that the support token is confined to `support/session*` (tasks 64, 66 and 67).
    - Check: no code path reads `COOKIES.support` except `supportClient()`, the proxy branch for `support/session*`, and the `/api/session/support` endpoint.
    - Method: `trail grep "COOKIES.support"`.
85. **Verify** that impersonation leaves the staff session intact (task 68).
    - Check: `POST` and `DELETE` on `/api/session/impersonate` write only the impersonation cookie, and `DELETE` restores the staff `locals.session`.
    - Method: trace `session.ts` from the cookie read to `client(scope)`.
86. **Verify** that every guard in tasks 70 to 73 runs in server `load` and none runs only in the browser, and that `next=` carries a path and never an origin.
    - Method: read each `+layout.server.ts`.
87. **Verify** that `can()` fails closed (task 20).
    - Check: every branch that has no role or capability returns `allowed: false` for write actions.
    - Method: trace `can.ts` together with `actions.ts`.
88. **Verify** that confirmation tokens and secrets never leave component state (tasks 48 and 54).
    - Check: no `goto`, `URLSearchParams`, `localStorage`, `console` or Sentry call receives `confirm_token` or the value of `CopySecret`.
    - Method: `trail grep "confirm_token"`, and read `CopySecret.svelte`.
89. **Verify** that every query key starts with the scope (tasks 23 and 26), and that `createIntentMutation` cannot retry (task 25).
    - Method: read `keys.ts`, `intent-mutation.svelte.ts` and the guard spec.
90. **Verify** that every timer, socket, stream and poll from tasks 32, 35, 41 and 47 has a teardown path and does not start on the server.
    - Method: for each `setTimeout`, `setInterval`, `new WebSocket` and `getReader`, trace it to its `clearTimeout`, `clearInterval`, `close` or `cancel`.

### Validation tasks

91. **Run** `pnpm exec vitest --run src/lib/server` with new cases in `proxy-allowlist.spec.ts` and a new `src/routes/api/v1/[...path]/proxy.spec.ts`.
    - Input: the support token on `teams/x`, no support cookie on `support/session`, and `admin/users` with an account token.
    - Expected: refused, refused and allowed.
    - Validates: 65, 66, 83 and 84.
92. **Run** a session endpoint spec for `/api/session/support` and `/api/session/impersonate`.
    - Input: a valid code, a wrong code, `DELETE` without a session, and start then stop impersonation.
    - Expected: the cookie is set, nothing is set and the error passes through, `DELETE` is idempotent, and the staff cookies are unchanged after stop.
    - Validates: 67, 68 and 85.
93. **Run** guard e2e `e2e/guards.e2e.ts` against the mocked API.
    - Input: signed out on `/workspaces`, onboarding incomplete, a non-member on `/w/<id>`, a malformed workspace id, a missing connection, a non-staff user on `/admin`, and `/admin/support/session` without the cookie.
    - Expected: `/login?next=/workspaces`, `/welcome`, `/workspaces` with a notice, a 404, the connections page with a notice, a 404, and `/admin/support/access`.
    - Validates: 63, 70 to 73, and 86.
94. **Run** `can.spec.ts` with an unknown role and a missing `capabilities`.
    - Expected: every write is blocked and every read is allowed.
    - Validates: 20 and 87.
95. **Run** `confirm-token.svelte.spec.ts`.
    - Input: a token received, then the input edited; a token received, then the dialog closed; a token received, then 15 minutes passed.
    - Expected: the token is cleared each time, and the URL and `localStorage` are unchanged.
    - Validates: 54 and 88.
96. **Run** `keys.guard.spec.ts` against a fixture file that holds a literal `queryKey: ["x"]`.
    - Expected: the spec fails and names the file.
    - Validates: 26 and 89.
97. **Run** the socket, poll and SSE specs (tasks 33, 40 and 42) with `--sequence.shuffle`.
    - Expected: green, with no open handles reported.
    - Validates: 90.
98. **Run** `flow.svelte.spec.ts` with a duplicate submit and a panel closed during the flight.
    - Expected: one request, and the flight aborted with no state written after the abort.
    - Validates: 60 and 62.
99. **Run** shell e2e `e2e/shell.e2e.ts` at 1440, 900 and 390 px with axe.
    - Expected: a rail at 1440 px, a drawer at 900 px and below, the sidebar swapped on entering a connection, a bottom sheet for the panel at 390 px, no horizontal scroll, and axe clean.
    - Validates: 74 to 82.
100. **Run** the whole suite: `pnpm check`, `pnpm lint`, `pnpm knip`, `pnpm test:unit`, `pnpm test:e2e`, `pnpm check:i18n` and `pnpm routes:check`.
     - Expected: all green, and knip reports nothing unused.
     - Validates: every task.

Total: 82 slices, 8 verifications and 10 validations, 100 tasks.

### Solution archive

101. **Add** an entry to `.agents/resources/solution/` if task 66 or task 68 turns up a cookie that leaks across scopes. Mixing support and impersonation tokens is the same kind of bug as `auth-retry-refreshes-wrong-token-scope.md`. Skip this task if neither does.
