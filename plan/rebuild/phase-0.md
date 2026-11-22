# Phase 0 slices

Phase 0 of [pages.md](./pages.md) (tasks 0.1 to 0.16), broken into atomic tasks an agent can run one at a time. Each slice names its files and the test that closes it, and ends with `pnpm check`, `pnpm lint` and `pnpm test:unit` green (Prime Directive). The specs are in [foundations.md](./foundations.md) (F1 to F15) and, for the schema-change flow, [schema.md](./schema.md).

Ordering follows dependency, not the 0.x numbering: the test harness comes before anything that needs a mocked API, the notice cookie comes before the guards that redirect with a notice, and the proxy additions come before the admin and support guards.

## Already in place

These are built and are not sliced again: `ApiError` (it already carries `requestId` and `retryAfter`), `fieldErrorsOf`, `nextActionsOf` (`src/lib/api/errors.ts`), `idempotency.ts`, `session-refresh.ts`, `proxy-fetch.ts`, `src/lib/server/session.ts` (`COOKIES`), `proxy-allowlist.ts`, the socket bridge `src/routes/api/ws/[workspaceId]`, and the primitives in `src/lib/components/ui`. Already in `package.json`: `msw`, `svelte-sonner`, `mode-watcher`, `@tanstack/svelte-query`, `@tanstack/svelte-virtual`, the `@codemirror/*` packages, `sveltekit-superforms`, `formsnap`, `zod` (now a runtime dependency), `@internationalized/date` and `@axe-core/playwright`.

### Contract sync (done before the slices)

`src/lib/api/generated` is regenerated from the `openapi.json` of 0caa8b0 and a2ea03e (closed enums, discriminated unions, socket frames). `openapi-ts.config.ts` now:

- keeps orphan schemas, because the socket frames (`WorkspaceServerMessage`, `WorkspaceEvent`, `WorkspaceClientFrame` and every event under them) have no path;
- excludes `PullEnvelope`, the one orphan that belongs to an `internal` route;
- runs the `zod` plugin, which writes `zod.gen.ts`. Its objects drop unknown fields, which is the lenient parse the socket doc asks for.

What the new contract changed in this plan:

| Change in the contract                                                                                                                                | Where it lands                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| Socket frames are schemas; parse them leniently, and treat an unknown `event` as "refetch"                                                            | Tasks 34, 37 and 40; F5                                    |
| Close codes: `4001`, `4003` and `1009` stop; `4009` and `1008` back off from 5 seconds; anything else from 1 second; a fresh token on every reconnect | Tasks 35 and 40; F5                                        |
| Server `ping` frames are answered with `pong`; `invalid_frame` errors are reported                                                                    | Tasks 35 and 40; F5                                        |
| Stream events are `data:` lines with a JSON `type`, and `:` comment lines are skipped                                                                 | Tasks 6, 32 and 33; F6                                     |
| Stream event payloads are not in the schema                                                                                                           | Task 32 yields `data: unknown`; backend question 31        |
| A submit's confirmation token is in the `CONFIRMATION_CHALLENGE` warning, with `expires_in_seconds`                                                   | Tasks 47, 54, 61 and 95; F8; schema.md                     |
| `warnings` is a union narrowed on `code`; `status` adds `refresh-needed`; `risk_level` adds `security_sensitive`                                      | Tasks 46, 57 and 61; schema.md                             |
| Fixed-value fields (roles, statuses, kinds) are enums                                                                                                 | Tasks 19 and 45 switch exhaustively on the generated types |

## Decisions

| #   | Decision                                                                                                                                                                                                                                                                 | Lands in |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| D1  | The socket frames come from the schema, so no frame shape is hand-written (C2).                                                                                                                                                                                          | 34       |
| D2  | The pure state machine and the offered modes go in `src/lib/domain/schema-change`; the rune view model and the panel go in `src/lib/features/schema-change`. This follows the Layers table, and F8 is corrected to match.                                                | 57 to 62 |
| D3  | The notifications bell ships with the inbox in task 1.5, not in the 0.16 shell, so the shell never shows a control with nothing behind it (Prime Directive). F1 is corrected to match. Task 79 now builds the mocked API for e2e, which F15 needs and the slices lacked. | 79       |
| D4  | The generator's `zod` plugin is on. Forms and the socket boundary use the generated schemas.                                                                                                                                                                             | 58       |

## Task list: 82 slices, 8 verifications and 10 validations, 100 tasks

### Slices

#### 0.2 Test harness first (F15), since every later slice tests against it

1. **Add** `src/lib/testing/axe.ts` exporting `expectNoAxeViolations(container: Element)`, which runs `axe-core` in the Vitest browser project.
   - Gap: browser specs have no axe check, and `axe-core` reaches the project only as a transitive dependency of `@axe-core/playwright`.
   - Fix: add `axe-core` as an explicit devDependency and write the helper so that it fails the test and lists each violation's `id` and target.
   - Touches: `package.json`, `src/lib/testing/axe.ts`, `src/lib/testing/axe.svelte.spec.ts`.
   - Done when the spec fails on a button with no name and passes once it has one.
2. **Add** msw setup for both Vitest projects: `src/lib/testing/api/server.ts` (`setupServer`, node) and `src/lib/testing/api/worker.ts` (`setupWorker`, browser), started by `server.setup.ts` and `worker.setup.ts`.
   - msw v3 names the option `onUnhandledFrame`. Both setups pass `failOnUnhandled` from `unhandled.ts`, which refuses the request and fails the test in `afterEach`, because msw's own "error" strategy answers a browser request with a 500 a view could swallow. Same-origin requests outside `/api/` are Vite loading modules and pass through.
   - The worker is a `globalThis` singleton: Vitest's browser runner loads a setup file and a spec's import of it as two module instances, and msw refuses to patch `WebSocket` twice.
   - Touches: the files above, `msw/vite` (`worker-only`) and `setupFiles` in the `client` and `server` projects of `vite.config.ts`, and the lint rule, which lets `src/lib/testing` import the generated client (specs reach it through `op` in `handlers.ts`).
   - Done when an unmocked request fails a test in each project.
3. **Add** the typed handler builder `handle(operation, resolver)` in `src/lib/testing/api/handlers.ts`, so the resolver's return type is the generated `*Responses` type from `#lib/api/generated/types.gen.ts` (C2).
   - Done when a `// @ts-expect-error` spec shows that a wrong field fails `pnpm check`.
   - The same file exports `frame<E extends WorkspaceEvent["event"]>(event, fields)`, which builds socket frames typed by the generated `WorkspaceEvent`, for the fake socket in task 5.
4. **Add** the base fixtures in `src/lib/testing/api/fixtures/`: `users.ts` (signed-in user, superadmin, onboarding incomplete), `teams.ts` (a workspace for each role), and `connections.ts` (read-write, read-only with `capabilities.privileges.is_read_only`, and `baseline_required`). Each is typed against the generated types.
   - Done when each fixture is used by at least one later spec, which knip enforces.
5. **Add** `src/lib/testing/realtime/fake-socket.ts`: a `WebSocket` stand-in that can `open()`, `play(frame)`, `serverClose(code, reason)` and `failHandshake()`, and records `send` calls. `close()` stays the client's standard API and is recorded as `clientClose`; `fakeSockets()` is the factory the socket under test is given.
   - Done when its own spec exercises each method.
6. **Add** `src/lib/testing/realtime/sse-stream.ts`: `sseResponse(events, { split?, errorAfter?, tearAfter?, heartbeat?, padding? })`. It returns a `Response` whose `ReadableStream` writes each event as a `data: {"type": ...}` line, as SSE Shared Conventions describes. Options can split a line across chunks, send a `{"type": "error"}` event after 200, end mid-event, add `: heartbeat` comments, or add the 4 KB padding comment before the first event.
   - Done when its own spec reads each variant back.

#### 0.1 Primitives (F11)

7. **Add** the overlay primitives sheet, popover, tooltip, hover-card and context-menu with `pnpm dlx shadcn-svelte@latest add`, into `src/lib/components/ui/<name>`.
   - Done when one `<name>.svelte.spec.ts` for each opens the primitive, closes it with Escape, checks that focus returns to the trigger, and passes task 1's axe check. The sheet spec covers `side="right"` and `side="bottom"`, which F1 uses for bottom sheets on phones.
8. **Add** sonner and alert primitives.
   - Done when the sonner spec shows a toast announced through `aria-live="polite"` (svelte-sonner's mechanism; it sets no `role="status"`) and passes axe once the enter transition settles, and the alert spec renders the default and destructive variants and passes axe.
9. **Add** the radio-group, toggle-group and pagination primitives.
   - Done when a spec for each covers arrow-key movement and the selected state, and passes axe.
10. **Add** the command and calendar primitives.
    - Done when the command spec filters by typed text and selects with Enter, and the calendar spec moves by day with the arrow keys and selects with Enter, using `@internationalized/date`.
    - Two registry defects are fixed in the primitives: `command-list.svelte` wraps its children in `Command.Viewport`, without which the input has no `aria-controls` (axe `aria-required-attr`), and `calendar-header.svelte` renders a `<div>` instead of `<header>`, which becomes a second banner landmark once the date picker portals the calendar to `<body>`.
11. **Add** `src/lib/components/combobox/Combobox.svelte` composed from popover and command. shadcn-svelte ships it as a recipe, not a registry item.
    - Props: `items`, `value` (bindable), `placeholder`, `label`, `onSearch?` for remote lists.
    - Done when the spec covers keyboard selection, the empty result, and `aria-expanded` and `aria-controls`.
12. **Add** `src/lib/components/date-picker/DatePicker.svelte` composed from popover, calendar and a text input. It takes and returns a `CalendarDate` and shows the date in the viewer's locale.
    - Done when the spec covers picking, typing, clearing and choosing again (see the archive entry `native-datetime-clear-reselect-desync.md`).
13. **Add** the sidebar primitive with `shadcn-svelte add sidebar`, including its `#lib/hooks/is-mobile.svelte.ts`.
    - Done when the spec covers expanded, collapsed and mobile drawer states, and passes axe.
    - The English the registry ships in the slice's primitives (sheet close, pagination, command dialog, sidebar toggle and drawer title) goes through Paraglide messages in `en` and `de`.

#### 0.3 Formatting and values (F10)

14. **Add** `src/lib/domain/format/time.ts`: `formatAbsolute(iso, zone, locale)` and `formatRelative(iso, now, locale)`, with `Intl` taking the zone and the Paraglide locale. An invalid ISO string returns `null`, never `Invalid Date` (archive entry `raw-timestamp-rendered-without-formatting.md`).
    - Done when specs cover DST boundaries, UTC versus `Pacific/Auckland`, future and past times, and invalid input.
15. **Add** `src/lib/domain/format/quantity.ts`: `formatDuration(ms)`, `formatBytes(n)`, `formatCount(n)` (compact form above 10,000) and `formatMoney(amount, currency, locale)`.
    - Read the amount unit (major or minor) in `src/docs/api/billing.md` before writing `formatMoney`.
    - Done when specs cover 0, negative values, `NaN`, `Infinity`, values above 2^53 passed as strings, and a currency with zero decimals (JPY).
    - Each formatter also takes the viewer's locale and returns `null` for a value that is not finite. `formatMoney` reads `amount_minor` (minor units, billing.md) and moves the decimal point in the string, so a large amount is not rounded.
16. **Add** `src/lib/domain/values/encode.ts` with `encodeValue(pgType, input)` for `bigint` and `numeric` (string), `timestamptz` (UTC ISO), `interval` (ISO duration), `bytea` (base64), `json` and `jsonb` (text), arrays, and the `{"$default": true}` sentinel.
    - An input it cannot encode returns `{ ok: false, reason }`; it never throws.
    - The input is the editor's cell (`CellInput`: text, a boolean, `null`, `DEFAULT` or an array of these). Type names are reduced by `pg-type.ts` (`int8`, `numeric(10,2)`, `_int4`, `bigint[]`). `json`/`jsonb` is sent as JSON text, which the API parses, because that is the only form in which a string document or a literal `{"$default": true}` survives; the round-trip spec therefore goes through that parse.
17. **Add** `src/lib/domain/values/decode.ts` with `decodeValue(pgType, wire, { sensitive })`, its inverse. A masked column decodes to `{ masked: true }`, which no editor can read back as a value, and so does the `••••••` placeholder in a column that is not text. A wire value that does not fit its type decodes to `{ unreadable: true }` for the Unknown cell (C43).
18. **Add** `src/lib/domain/values/values.spec.ts`: round-trip tests so that `decode(encode(x)) === x` for every type in tasks 16 and 17. It covers `numeric` precision past `Number`, negative intervals, a leap second, an empty `bytea`, nested arrays, and NULL versus `$default`.

#### 0.4 Access (F2)

19. **Add** `src/lib/domain/access/actions.ts`: the action table (`schema.change`, `rows.write`, `migration.apply`, `members.invite`, and the others). Each row has a minimum role and conditions, copied from the Roles table in every area plan, and cites the plan's file next to the row. Roles are the generated `WorkspaceRole`, and the rank table is typed `satisfies Record<WorkspaceRole, number>`, so a new role fails `pnpm check`. Plan limits are named by the numeric fields of the generated `PlanLimits` (`PlanLimitKey`). The connections and backups plans have no Roles table, so those rows take their minimum role from the authorization matrices in `src/docs/api/connections.md` and `src/docs/api/backups.md`; baseline gates `schema.change` and the migration writes, because connections.md blocks migration operations while `baseline_required` and every schema change registers a migration.
20. **Add** `src/lib/domain/access/can.ts`: `can(action, ctx)` returns `{ allowed: true }` or `{ allowed: false, blocker: { code, label, message? }, presentation: "hidden" | "disabled" }` (A8).
    - Guest and role refusals return `hidden`. Read-only, baseline and plan-limit refusals return `disabled`.
    - A missing role or capability blocks every write (fails closed). An unrecognised role keeps only viewer-level reads, which every member has, and refuses the rest as `disabled` (`role_unknown`), since a refetch can fix it. A connection without a privilege report is read-only (connections.md), and a context with no connection refuses connection-gated actions as `connection_unknown`.
    - Checks run guest, impersonation, role, connection, then plan limit, so a viewer is never told to fix a connection. `connectionAccess(connection)` turns a `ConnectionResponse` into the connection input.
21. **Add** `src/lib/domain/access/can.spec.ts`: a table test of every action against owner, admin, editor, viewer, guest, impersonation, a read-only connection, `baseline_required`, plan limit reached, and an unknown role.

#### 0.6 Query client and keys (F3), before errors so that the error adapter can refetch

22. **Add** `src/lib/features/query/client.ts`: `createQueryClient()`, created once per page load in the root layout (never at module scope on the server, C19). Defaults: `mutations.retry: 0` (C14), and read retries skip 4xx answers (`retryRead`: at most two more tries, on a 5xx or a lost request). Queries are `enabled: browser`, so the server renders from `load` data only, with `staleTime` 30 seconds. The root layout wraps the app in `QueryClientProvider`.
23. **Add** `src/lib/features/query/keys.ts`: `scopedKey(scope, area, resource, ...params)`, typed so that the first element is always `scopeKey(scope)`. Area `keys.ts` files may only build keys with it.
24. **Add** `src/lib/features/query/seed.ts`: `seedFromLoad(data, loadedAt)`, which sets `initialData` and `initialDataUpdatedAt` from the server's timestamp so that data is held once (C3). A server clock ahead of the browser's is capped at now, so the data is not kept fresh past its time.
25. **Add** `src/lib/features/query/intent-mutation.svelte.ts`: `createIntentMutation(fn, { idempotent })`. It allows one flight per intent, exposes `pending` for disabling the button, creates one idempotency key per submission (`#lib/api/idempotency.ts`, C49), and never retries. `submit(vars)` is a new intent (a call while one is in flight returns the same promise); `retry()` resends the failed intent with its key, once, and only when `idempotent` (C14). `pending`, `data` and `error` are set in the same tick as the submit and settle, not from the observer's batched state.
26. **Add** `src/lib/features/query/keys.guard.spec.ts`: a node test that scans `src/lib/features/**/*.ts` and fails on any `queryKey:` that is not built with `scopedKey` or an area `keys.ts`. It scans `src/routes` too, and `.svelte` files, and checks itself against a sample of good and bad keys.
27. **Add** `src/lib/features/access/freshness.ts`: when a 403 says that the role changed, or the socket says the viewer's role changed, invalidate the session role and connection keys of the current scope.
    - Read the 403 code in `src/docs/api/teams.md` first. If the doc names no such code, record it in `backend-questions.md` and stop.
    - Built after backend question 32 was answered (2026-11-22): every role refusal is `403 INSUFFICIENT_ROLE` with `required_role`, `current_role` and `allowed_roles`, and the socket sends `member_role_changed`. The proxy fetch reports a workspace `INSUFFICIENT_ROLE` (`onRoleRefused`), the workspace layout `load` declares `depends(WORKSPACE_ROLE)`, and the layout reloads the role and the workspace's connection keys on either signal, once per burst (`createRoleRefresh`).

#### 0.5 Errors (F4)

28. **Add** `src/lib/features/errors/present.ts`: `presentError(err, messages)` turns an `ApiError` into one of these: `session-ended`, `forbidden` (message and `nextActionsOf`), `not-found`, `conflict`, `too-large`, `fields` (placed with `fieldErrorsOf`, the rest form-level), `rate-limited` (`retryAfter`), or `failed` (retry for reads, keep the draft for mutations). The kinds match the rows of the F4 table. It takes `{ operation: "read" | "mutation", fields? }`: the field names are the request's dotted paths, and anything else goes to `form`. A 4xx outside the table (400, 405) is `failed` without Retry, since asking again gets the same answer. Messages resolve area map, then common map, then the kind's default; the server's own `error` text is never shown.
29. **Add** `src/lib/features/errors/messages.ts`: the common code-to-message map in Paraglide (`messages/*.json`) and the `AreaMessages` type that each area's `messages.ts` implements. Area maps are written in their own phases.
30. **Add** `src/lib/features/errors/report.ts`: `reportSwallowed(err, context)` sends errors a view swallows to Sentry through `sentry-scrub.ts` (C47, C8, C9). `beforeSend` does not scrub exception text, and an `ApiError`'s message can echo row values, so for those only status, code and request id are sent; other errors keep name and stack with URLs redacted.
31. **Add** `src/lib/features/errors/present.spec.ts`: one case per F4 row, `Retry-After` given in seconds, a 413 without the envelope, a 422 with one placed field and one unplaced field, and an unknown code that falls back to the common message and never shows the raw code.

#### 0.7 SSE reader (F6)

32. **Add** `src/lib/api/sse.ts`: `readSse(response, signal)` returns an `AsyncIterable` of `{ event, data }`.
    - It reads `data:` lines across chunk boundaries, parses each as JSON with a `type`, and skips `:` comment lines (heartbeat and padding).
    - It yields `{ type, data: unknown }`, because the stream event schemas are not published (backend question 31). Each area narrows `data` when it is built.
    - A `type: "error"` event after 200 becomes a thrown `ApiError`, and a stream that ends without `done` or `error` throws a torn-stream error.
    - On abort it cancels the reader (C15; archive entry `unguarded-abort-signal-plumbing.md`). It never reconnects.
    - Export it from `#lib/api/index.ts`, with `STREAM_TORN` and `STREAM_MALFORMED`.
    - `data` is the whole parsed event, `type` included. The stream `error` is an `ApiError` with status 200 and the event's `code`; a torn stream is status 0, like a lost request, so `presentError` offers Retry on a read. A non-2xx response is read as the API's envelope. Multi-line `data:` fields and CRLF follow the SSE standard. Abort cancels the reader even while a `read()` is pending, and every exit (done, error, a consumer `break`) cancels and releases it.
33. **Add** `src/lib/api/sse.spec.ts` using task 6: a split line, heartbeat and padding comments skipped, error after 200, abort mid-stream (the reader is released), a torn stream (it fails, it does not hang), and a `data:` line that is not JSON (it fails with its own error).

#### 0.9 Workspace socket (F5)

34. **Add** `src/lib/api/realtime.ts`: `parseServerMessage(raw: string)` returns one of `{ kind: "event", event: WorkspaceEvent }`, `{ kind: "control", frame }` (ping, pong or error), `{ kind: "unknown", event: string }` or `{ kind: "invalid" }`.
    - Known events are parsed with the generated `zWorkspaceServerMessage`, which drops unknown fields. An `event` name outside the generated union returns `unknown` instead of failing, as the doc asks.
    - It is exported through `#lib/api/index.ts` with the frame types, so features never import `generated` (lint enforces it).
    - Done when `realtime.spec.ts` covers a known event with an extra field (parsed, field dropped), an unknown event, a server ping, and malformed JSON.
    - The known names come from the generated `zWorkspaceEvent` options, so a name is `unknown` only when the build truly lacks it; a known name whose fields do not match is `invalid`. `PONG` is the one client frame.
35. **Add** `src/lib/features/realtime/socket.svelte.ts`: `WorkspaceSocket`.
    - It connects to `/api/ws/[workspaceId]` after `refreshSession(workspace(id))`.
    - Close codes follow F5: `4001`, `4003` and `1009` stop (`4003` ends the workspace session; `4001` and `1009` are reported to Sentry as client bugs). `4009` and `1008` back off 5, 10, 20 and 30 seconds. Any other close backs off 1, 2, 4, 8 and 30 seconds. Each wait has jitter, and every reconnect calls `refreshSession(workspace(id))` first.
    - It answers a server `ping` with `{"type": "pong"}` and sends no other frame. An `invalid_frame` error is reported.
    - `status` is a `$state` of `connecting`, `connected`, `reconnecting` or `stopped`, with a `reconnectingSince` timestamp and `reconnectingLong`, set after 5 seconds, for the banner.
    - The ladder restarts after a connection that stayed up 30 seconds, so the 4009 accept-then-close does not reset it. A refresh answered 403 is a kill; a 401 `session_ended` stops quietly; a refresh that fails otherwise counts as a 1006 close. Close codes, waits and the bridge URL are in `protocol.ts`.
    - It does nothing on the server (C19; archive entry `svelte-ondestroy-runs-during-ssr.md`).
36. **Add** `src/lib/features/realtime/registry.ts` (it holds no runes): `acquireSocket(workspaceId)` and `release()`, reference-counted, so that a second subscriber reuses the first socket and the last release closes it (C18).
37. **Add** `src/lib/features/realtime/dispatch.ts`: `subscribe(type, { workspaceId, connectionId? }, handler)`. Every handler drops frames whose `workspace_id` or `connection_id` does not match, the same handler is never registered twice (a second subscribe is counted and released on the last unsubscribe), and an `unknown` result from task 34 is counted and refetches the workspace's live keys through task 38.
38. **Add** `src/lib/features/realtime/invalidation.ts`: the event-to-keys map from F5. Keys are built with the area `keys.ts` builders and debounced for at least 250 ms per key. Pages never invalidate by hand.
    - The area `keys.ts` files do not exist yet, so the map names areas and resources and builds prefixes with `areaKey(scope, area?, resource?)` from `keys.ts` (no area means the whole scope). The map is `satisfies Record<WorkspaceEventName, ...>`, so a new event fails `pnpm check` until it is placed.
39. **Add** kill-event handling in `socket.svelte.ts`: `workspace_deleted`, `member_left` whose `entity_id` is this user, and `share_link_revoked` arrive before the server's `4003` close. They close the socket without reconnecting, call `DELETE` on the workspace session through `/api/session`, and go to `/workspaces` with a notice (task 63). `ui_toast` goes to the toaster through `toast()`.
    - The endpoint is new: `DELETE /api/session/workspace/[workspaceId]` calls `Session.leaveWorkspace()`, which drops that workspace's token, guest session and share mapping and leaves the account and other workspaces alone; the browser calls it through `leaveWorkspace()` in `#lib/api`. `share_link_revoked` kills only a guest session, since only connections opened through the link are cut; a member's socket treats it as an ordinary event. `ui_toast` is shown only when `entity_id` is this person. The notice is a code from `src/lib/notices.ts`, passed as `?notice=` to the endpoint, which sets it with task 63. The tab then loads `/workspaces` as a new document (`location.replace`) rather than a client navigation, so nothing it cached from the workspace outlives the access; the toast comes from the notice cookie on that load. `/workspaces` itself is built with the workspace area.
40. **Add** `src/lib/features/realtime/socket.svelte.spec.ts` using task 5: every close code in F5 (stop or the right backoff ladder, with a seeded jitter), a refresh before each reconnect, `pong` sent for a server `ping`, an unknown event refetching, the reconnecting status after 5 seconds, duplicate subscribers, cross-workspace frames dropped, debouncing (three events, one invalidation), teardown on release, and no socket on the server.

#### 0.8 Bounded polling (F7)

41. **Add** `src/lib/features/realtime/poll.svelte.ts`: `createPoll(read, { intervalMs, deadlineMs | maxAttempts })` with `state` of `running`, `done` or `gave-up` (C16).
    - It pauses while `document.hidden` and makes one immediate read on `visibilitychange` back to visible.
    - It aborts the in-flight read on destroy and never starts on the server.
    - `start()` returns the teardown, for `$effect(() => poll.start())`. `isDone(value)` decides `done`; `restart()` is "check again" with a fresh bound. A 4xx other than 429 ends in a fourth state, `failed`, because asking again gets the same answer; a 5xx, a 429 or a lost request is retried within the bound. A return to view during a read does not start a second one.
42. **Add** `src/lib/features/realtime/poll.svelte.spec.ts` with fake timers: the deadline reached, the attempt cap reached, a pause while hidden with no reads, a resume with one read, and teardown that cancels the timer and aborts the read.

#### 0.10 Composite components (F11)

43. **Add** `src/lib/components/states/{EmptyState,ErrorState,NotFound,Unknown}.svelte`.
    - `ErrorState` takes the output of `presentError` and shows the `requestId` in a "Details" disclosure (F4).
    - `Unknown` renders the "Unknown" cell with a tooltip (C43).
44. **Add** `src/lib/components/async-view/AsyncView.svelte`, which takes a query result and snippets for `loading`, `empty`, `success`, `warning`, `blocked` and `error` (C24). The defaults come from task 43, and `blocked` renders an access blocker.
45. **Add** `src/lib/components/badges/StatusBadge.svelte`, with icon and text for every connection, migration, backup and job state in the generated enums. Each map is typed `satisfies Record<TheEnum, ...>`, so a new value fails `pnpm check`. It never relies on colour alone (C29), and a value from a newer server renders `Unknown` at runtime.
    - As built: `kind` is `connection`, `baseline` (lifecycle), `migration` (`MigrationResponse.status`), `backup`, `restore` (`RestoreSessionState`) or `job` (`DiffJobStatus` and `RestoreJobResponse.status`). Text stays the foreground colour and only the icon and border take the tone, because the state tokens fail contrast as text on the light theme.
46. **Add** `src/lib/components/badges/RiskBadge.svelte`, which shows the generated `RiskLevel` (`safe`, `normal`, `risky`, `destructive`, `security_sensitive`) with `risk_reasons` in a hover-card. A missing or unknown level renders as risky (C48).
47. **Add** `src/lib/components/countdown/Countdown.svelte`, which counts down either to an `expiresAt` from the server (clock skew corrected with `serverNow`) or for an `expiresInSeconds` counted from when the answer arrived (for `CONFIRMATION_CHALLENGE`). It announces through `aria-live="polite"` once a minute, and calls `onExpire` exactly once.
    - As built: `source` is `{ expiresAt, serverNow? }` or `{ expiresInSeconds }`, with `receivedAt` defaulting to first render. An unreadable time counts as already expired. A new deadline starts a new count with its own `onExpire`.
48. **Add** `src/lib/components/copy-secret/CopySecret.svelte`: masked by default, with reveal and copy. The value is never logged, never put in `title` or `aria-label`, and never sent to Sentry.
49. **Add** `src/lib/components/code/CodeView.svelte`: a read-only CodeMirror view with SQL highlighting and a theme that follows the colour tokens. The view is created in `$effect` and destroyed in its cleanup.
    - As built: the theme in `code/theme.ts` reads the CSS tokens, so dark mode needs no second theme; syntax colours mix a token toward the text colour for contrast. `@lezer/highlight` is a direct dependency for the tags. Until the view mounts (and on the server) the SQL shows in a plain block.
50. **Add** `src/lib/components/code/SqlEditor.svelte`: an editable CodeMirror editor with `@codemirror/lang-sql` completion from a `schema` prop and a bindable `value`. The binding must not loop (archive entry `svelte5-competing-effects-revert-bindable-state.md`).
51. **Add** `src/lib/components/data-table/DataTable.svelte`: virtualised with `@tanstack/svelte-virtual`, with sort and filter callbacks (driven by the server), row selection, and grid keyboard navigation (arrow keys, Home, End, Page Up and Page Down, `aria-rowcount`) (C28).
    - Keyed `each` uses a caller-supplied `rowKey` (archive entry `keyed-each-duplicate-key-from-api-data.md`).
    - Headers are sticky (archive entry `sticky-headers-see-through-gaps-and-collision.md`).
    - As built: `data-table/virtual.svelte.ts` wraps the TanStack `Virtualizer` as rune state, because `createVirtualizer` republishes one instance through a store and `fromStore` compares by identity, so scrolling never redrew. The scroll, sticky and row geometry is inline so it does not depend on the stylesheet. Repeated keys are dropped, keeping the first. `onEndReached` fires once per loaded length.

#### 0.11 Confirmations and risk (F8)

52. **Add** `src/lib/components/confirm/ConfirmDialog.svelte`, which names the target and the consequence, puts the destructive button last, and focuses Cancel first.
53. **Add** `src/lib/components/typed-confirm/TypedConfirmDialog.svelte`, whose confirm button is enabled only when the input equals `expected` exactly, with no trimming and no case folding.
54. **Add** `src/lib/features/confirm/confirm-token.svelte.ts` and `ConfirmTokenDialog.svelte`. For a schema change, the token and `expires_in_seconds` come from the `CONFIRMATION_CHALLENGE` warning of the submit answer (a preview's `confirm_token` is ignored). For a query, they come from the `409 CONFIRMATION_REQUIRED` `detail`.
    - The token is held only in the dialog's `$state` and cleared on input change, on close, and when the `Countdown` from task 47 expires.
    - It is never put in a URL, in storage or in a log (C8, C41). It resends the same body with `confirmed: true` and the token.
55. **Add** `src/lib/features/risk/RiskView.svelte`, which shows `risk_level`, `risk_reasons` and the SQL in `CodeView`. An unclassified risk is shown as risky (C48).
56. **Add** `src/lib/features/billing/limit/PlanLimitPrompt.svelte` and `isPlanLimit(err)`. On a 402 or a plan refusal it shows the limit, the current use, and a link to the plans.
    - As built: both dialogs sit on the shadcn `alert-dialog` (role `alertdialog`). `ConfirmDialog` runs the work itself through `onConfirm(signal)`, so a second press cannot send it twice, and any close aborts the signal. `TypedConfirmDialog` wraps it and clears the field on every close. `ConfirmTokenDialog` is opened with `ask(challenge)`; `ConfirmTokenHold` gives the token out once through `take`, refuses it after `expires_in_seconds` by the clock as well as by the `Countdown`, and the dialog says when a token expired or was spent rather than leaving a dead button. `inputKey` is the caller's signal that the body changed.
    - As built: no route types its 402 body, so `PlanLimitPrompt` takes the `PlanLimitKey`, the workspace's `PlanLimits` and the use the caller holds, and shows Unknown for a figure it lacks. Only `billing.manage` gets the plans link, since billing answers 404 to everyone else.

#### 0.12 Schema-change flow (F8, schema.md)

57. **Add** `src/lib/domain/schema-change/machine.ts` (decision D2), a pure `transition(state, event)` with the states `draft`, `previewing`, `previewed`, `submitting`, `applied`, `pending`, `needs_confirmation`, `blocked`, `failed` and `stale`.
    - An edit after a preview discards the preview and the token.
    - `STALE_SCHEMA` and `status: "refresh-needed"` lead to `stale`, then a re-preview.
    - `MIGRATION_REGISTRATION_REQUIRED` resubmits with `apply_mode: "pending"`.
    - `save_as_migration` is never part of any body (CLAUDE.md).
58. **Add** the zod re-exports that forms need to `#lib/api/index.ts` (the plugin is on, decision D4). Add `src/lib/features/forms/schema.ts` with `formSchema(zSchema)`, which adapts a generated zod schema to superforms' `zod4` adapter.
    - Done when a spec shows a request body's `maxLength` and `pattern` rejected in the browser with no constraint written by hand.
59. **Add** `src/lib/domain/schema-change/apply-modes.ts`: `offeredModes(preview, policy)` turns `risk_level`, `next_actions` and `review_required_risk_levels` into the modes on offer.
    - When the risk level is listed in `review_required_risk_levels`, `now` and `background` are dropped and `review_required` is offered.
    - `queued` is never offered, and `pending` is labelled "Save for later".
60. **Add** `src/lib/features/schema-change/flow.svelte.ts`, a rune view model that drives the machine.
    - The preview sends `dry_run: true`. The submit sends `dry_run: false`, `apply_mode` and `base_schema_epoch`.
    - There is one flight at a time with an `AbortController` that is aborted when the panel closes (archive entry `modal-close-aborts-embedded-async-flight.md`).
    - The flow is disabled before any request when `can("schema.change")` refuses.
61. **Add** `src/lib/features/schema-change/SchemaChangePanel.svelte`, which renders the preview fields exactly as returned, with `warnings` narrowed on `code` (one view per generated warning type, switched exhaustively), the mode choice, `ConfirmTokenDialog` (with typed confirmation for destructive changes), the `READ_ONLY_CONNECTION` details, `ENUM_VALUE_DROP_UNSUPPORTED` and field errors.
62. **Add** `src/lib/domain/schema-change/machine.spec.ts` and `src/lib/features/schema-change/flow.svelte.spec.ts`: every transition, and one msw case for each row of the Answer table in schema.md.
    - As built: the machine never holds a token; `needs_confirmation` requires the `CONFIRMATION_CHALLENGE` warning, and the flow reads the challenge on arrival for the dialog. `MIGRATION_REGISTRATION_REQUIRED` returns to the preview with `pending` as the only mode, so the person resubmits knowingly. An abandoned submit returns to the draft, since it may have reached the server. The flow re-previews by itself once per action after a stale answer, using the larger of the caller's epoch and the server's, then waits for the person. `offeredModes` offers only `pending` when the policy cannot be read; schema-change docs list no `next_actions` codes, so only a code naming a mode is read (preferred). `formSchema` returns both superforms adapters; `zAccessRequestBody` is the first re-exported body. `panel.svelte.spec.ts` covers the panel itself.

#### 0.15 prerequisite: notices

63. **Add** `src/lib/server/notice.ts`: `setNotice(cookies, code)` and `takeNotice(cookies)`, a one-shot httpOnly cookie that carries a notice code (never free text) across a redirect. The root `+layout.server.ts` returns it and the shell shows it as a toast. Built with slice 0.9, which needs it for the kill flow. The codes and their messages are in `src/lib/notices.ts`; a cookie value that is not a code is dropped. The cookie is outside the `caly_` prefix so sign-out does not clear it.

#### 0.14 Proxy and session endpoints (F12)

64. **Add** the `support` and `impersonate` cookies to `COOKIES` in `src/lib/server/session.ts`, with `locals.session.supportClient()`. Sign-out clears both through the shared cookie prefix. While a live impersonation cookie is present, `#peek(ACCOUNT)` and `fetchFor(ACCOUNT)` select the impersonation token, so `/users/me` and every account page run as the viewed user (admin.md, `POST /users/{target_user_id}/impersonate`). The token is account-level (`workspace_id: null`): it is never chosen for a workspace scope or a guest session, it is never refreshed (a refused call clears the cookie and returns to the staff session), and workspace entry through `POST /auth/refresh` is refused while it is present, because the staff refresh token would mint a staff workspace token under a "Viewing as" banner. `locals.session.staffClient()` keeps the staff account token for `admin/*` and the stop call.
65. **Add** `/^admin\//`, `/^support\//` and `/^workspaces\//` to `ALLOWED` in `src/lib/server/proxy-allowlist.ts`.
66. **Restrict** the proxy in `src/routes/api/v1/[...path]/+server.ts` so that `support/session*` uses only the support cookie's token and is refused without it, and the support token is never attached to any other path. Account-scoped proxy calls go through the same `fetchFor(ACCOUNT)` selection as task 64, so they carry the impersonation token while it is live; `admin/*` and `support/*` always carry the staff token (support.md refuses impersonation tokens there), and workspace-scoped calls never carry it.
67. **Add** `src/routes/api/session/support/+server.ts`. `POST` verifies the code against the backend and sets the support cookie. `DELETE` ends the session on the backend and clears the cookie. Neither returns the token.
68. **Add** `src/routes/api/session/impersonate/+server.ts`. `POST` starts impersonation into its own cookie and leaves the staff session's cookies untouched. `DELETE` stops impersonation and clears only that cookie.
    - As built: the backend has no stop call, so `DELETE` only drops the cookie. The impersonation cookie outlives its token by an hour so a request after the end is told `impersonation_ended` instead of silently running as staff; the browser's proxy fetch then calls `onImpersonationEnded` and the root layout runs `invalidateAll`. A server `load` that meets a refused or ended view answers as the staff member, with the cookie already gone. While any impersonation cookie is present, workspace calls answer `403 impersonation_no_workspace`, `ensure(workspace)` and the workspace refresh return `forbidden`, the socket gets no token, and `/api/session/share` refuses, so no staff workspace token or guest session is used under a "Viewing as" banner. Sign-out uses the staff token, and a new sign-in drops both staff-only cookies. `supportOnly` and `staffOnly` in `proxy-allowlist.ts` decide the token; a workspace header on either is a 404. `POST /api/session/support` checks the 8-digit code before spending one of the five attempts.

#### 0.15 Layouts and guards (F1, F13)

69. **Add** `src/routes/(public)/+layout.svelte`, a bare layout with no sidebar.
70. **Add** `src/routes/(account)/+layout.server.ts`. Without an account session it redirects to `/login?next=` with the path only (no origin, which prevents an open redirect). When `completed_at === null` it redirects to `/welcome`.
71. **Add** `src/routes/w/[workspaceId]/+layout.server.ts`. It rejects an invalid UUID with a 404, gets the workspace token through the refresh, turns a 403 into a redirect to `/workspaces` with a notice (task 63), and lets a guest session in.
72. **Add** `src/routes/w/[workspaceId]/c/[connectionId]/+layout.server.ts`. It reads the connection, and a 404 redirects to `/w/[ws]/connections` with a notice.
73. **Add** `src/routes/admin/+layout.server.ts`, which returns `error(404)` unless `is_superadmin`, and `src/routes/admin/support/session/+layout.server.ts`, which redirects to `/admin/support/access` when there is no live support cookie.
    - As built: the shared redirects live in `src/lib/server/guards.ts` (`toLogin`, `away`, `unavailable`), each target localised with `localizeHref`. The onboarding check reads `onboarding_completed_at` from `GET /users/me`, which the guard already holds, instead of a second call to `/users/me/onboarding`; `/welcome` is exempt by `route.id`. A session that still holds its refresh token but cannot read `/users/me` answers 503, not a sign-in. The workspace guard reports `member` or `guest` (`Session.workspaceAccess`) and sends a staff member who is viewing as someone to `/workspaces` with `workspace_closed_while_viewing`. The connection guard treats 404 and 422 as missing. The admin guard reads `Session.staffUser()`, the signed-in person even while viewing as another user. Child guards `await parent()` so the staff 404 wins over the support redirect. `src/lib/server/guards.spec.ts` runs every guard against the real `Session`. The guarded pages themselves arrive with their phases; the e2e in task 93 needs them.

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
79. **Add** the e2e mocked API (decision D3 frees this slot). `e2e/mock-api/server.ts` is a Node HTTP server that answers with msw's `getResponse(handlers, request)` using the handlers from task 3, started by `webServer` in `playwright.config.ts` with the build's API base pointed at it. `e2e/fixtures/session.ts` signs in through `/api/session/login` against it.
    - The production build's server `load` calls the API from another process, which the in-process msw from task 2 cannot intercept.
    - Done when a smoke e2e signs in and reads `GET /users/me` from the mock.
80. **Add** theme handling with `mode-watcher` in the root layout. It follows the system by default and is overridden by the preference. Pages use tokens only (C27).
81. **Add** `src/lib/features/shell/title.ts`: `pageTitle(...parts)` returns "Section · Object · Calyphant", and every layout added in tasks 69 to 73 uses it.
82. **Add** the `<Toaster>` mount and the workspace socket wiring to the workspace layout. The socket is acquired on entry, released on leave, and closed on `pagehide`.
    - As built: the shell links only to pages that exist. `src/lib/features/shell/routes.ts` reads the route tree with `import.meta.glob` (file names only) and `navFor`, the switchers, the crumbs and the Admin link all check `pageExists`, so every entry lights up in the same change as its page, and none of today's guarded areas shows a dead link. The sidebar is a drawer below 1024 px (`SIDEBAR_DRAWER_BREAKPOINT`, matching the `lg:` classes) and keeps the rail state in `localStorage`, not the primitive's cookie. The workspace layout reads the role from `GET /teams/workspaces` and swaps to the connection sidebar from `page.data.connection`; the admin layout swaps to the support-session sidebar by route id. Banner sources now: impersonation (countdown, Stop), the staff support session (countdown, End), read-only connection (dismissible), baseline required, offline, and the socket after five seconds of reconnecting. The root layout holds only providers; the demo home and `/about` moved to `(public)`, which carries the name and the language. The e2e mock runs with `tsx`; `session.e2e.ts` is the smoke test. Axe on the real stylesheet found the brand blue at 3.7:1 under white text, so `--primary` now uses `--brand-strong`.

### Verification tasks

83. **Verify** that the proxy's new prefixes (task 65) still refuse traversal and that `auth/` and `internal/` stay unreachable.
    - Check: `isAllowed("admin/../auth/login", ...)` is false and `isAllowed("internal/x", ...)` is false.
    - Method: read `proxy-allowlist.ts` and trace `isAllowed`.
84. **Verify** that the support token is confined to `support/session*` (tasks 64, 66 and 67).
    - Check: no code path reads `COOKIES.support` except `supportClient()`, the proxy branch for `support/session*`, and the `/api/session/support` endpoint.
    - Method: `trail grep "COOKIES.support"`.
85. **Verify** that impersonation leaves the staff session intact (task 68).
    - Check: `POST` and `DELETE` on `/api/session/impersonate` write only the impersonation cookie, and `DELETE` restores the staff `locals.session`. While the cookie is live, `client(ACCOUNT)` sends the impersonation token, `staffClient()` and `admin/*` send the staff token, and no workspace scope or guest session ever sends it.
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

91. **Run** `pnpm exec vitest --run src/lib/server src/routes/api/v1` with new cases in `proxy-allowlist.spec.ts`, `session.spec.ts` and a new `src/routes/api/v1/[...path]/proxy.spec.ts`. Both paths are named because Vitest reads each positional argument as a path filter.
    - Input: the support token on `teams/x`, no support cookie on `support/session`, `admin/users` with an account token, `users/me` while impersonating, `admin/users` while impersonating, and a workspace path while impersonating.
    - Expected: refused, refused, allowed, sent with the impersonation token, sent with the staff token, and sent without the impersonation token.
    - Validates: 64, 65, 66, 83, 84 and 85.
92. **Run** a session endpoint spec for `/api/session/support` and `/api/session/impersonate`.
    - Input: a valid code, a wrong code, `DELETE` without a session, and start then stop impersonation.
    - Expected: the cookie is set, nothing is set and the error passes through, `DELETE` is idempotent, and the staff cookies are unchanged after stop.
    - Validates: 67, 68 and 85.
93. **Run** guard e2e `e2e/guards.e2e.ts` against the mocked API.
    - Input: signed out on `/workspaces`, onboarding incomplete, a non-member on `/w/<id>`, a malformed workspace id, a missing connection, a non-staff user on `/admin`, and `/admin/support/session` without the cookie.
    - Expected: `/login?next=/workspaces`, `/welcome`, `/workspaces` with a notice, a 404, the connections page with a notice, a 404, and `/admin/support/access`.
    - Validates: 63, 70 to 73, and 86.
    - Status: passed against temporary stub pages in commit `dd060e5` and removed after, since Phase 0 has no pages in the guarded areas. The first Phase 1 slice that adds the area's pages restores the suite with `git show dd060e5:e2e/guards.e2e.ts` and runs it against the real pages.
94. **Run** `can.spec.ts` with an unknown role and a missing `capabilities`.
    - Expected: every write is blocked and every read is allowed.
    - Validates: 20 and 87.
95. **Run** `confirm-token.svelte.spec.ts`.
    - Input: a `CONFIRMATION_CHALLENGE` token received, then the input edited; then the dialog closed; then `expires_in_seconds` passed; and a preview answer carrying `confirm_token` (ignored).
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
    - Validates: 74 to 78 and 80 to 82.
    - Status: passed against temporary stub pages in commit `dd060e5` and removed after, since Phase 0 has no pages in the guarded areas. The first Phase 1 slice that adds the area's pages restores the suite with `git show dd060e5:e2e/shell.e2e.ts` and runs it against the real pages.
100.  **Run** the whole suite: `pnpm check`, `pnpm lint`, `pnpm knip`, `pnpm test:unit`, `pnpm test:e2e`, `pnpm check:i18n` and `pnpm routes:check`.
      - Expected: all green, and knip reports nothing unused.
      - Validates: every task.

Total: 82 slices, 8 verifications and 10 validations, 100 tasks.

### Solution archive

101. **Add** an entry to `.agents/resources/solution/` if task 66 or task 68 turns up a cookie that leaks across scopes. Mixing support and impersonation tokens is the same kind of bug as `auth-retry-refreshes-wrong-token-scope.md`. Skip this task if neither does.
