# Solution Patterns

Also called the **solution archive** — if a user or skill refers to "the
solution archive," this directory (`.agents/resources/solution/`) is it.

Catalogued problem → root-cause → fix patterns for bugs that were non-obvious
from reading the code once, or that recurred more than once in the same
session. This is a grep target, not a narrative — when debugging, search here
before re-deriving a diagnosis from scratch.

## How to use this

- Before debugging a non-trivial bug, grep this directory for the symptom,
  error text, or the mechanism you suspect, e.g.:
  `grep -ril "effect" .agents/resources/solution/`
  `grep -ril "abort" .agents/resources/solution/`
- If a match exists, apply its fix — don't re-derive the diagnosis.
- If a match is close but not exact, extend that file's "Where it recurs"
  section instead of creating a near-duplicate file.

## How to add an entry

One file per pattern, kebab-case filename, this frontmatter:

```md
---
name: kebab-case-slug
description: one-line symptom → cause, specific enough to match on
tags: comma, separated, grep, keywords
---
```

Body sections, in order:

- **Symptom** — what the user/log/console actually showed, in their words if
  possible.
- **Root cause** — the mechanism, not just "a bug".
- **Fix** — the concrete code change, not a vague direction.
- **Where it recurs** — other call sites or shapes to check next time this
  pattern shows up.

Only add an entry for a bug whose root cause was non-obvious from reading the
code once, or that appeared more than once in the same session. Routine typos
and one-off mistakes don't belong here — they add noise to future greps.

## Keeping entries current

An entry is a record of the best known fix, not of the first one. Moderate it:

- When you find a better fix for a catalogued problem (a root-cause fix where the
  entry has a per-call workaround, a guard or test where it has a habit, a
  simpler mechanism), rewrite that entry's **Fix** with it in the same change,
  and say in one line why the old fix fell short. Do not add a second entry for
  the same cause, and do not leave the old fix standing beside the new one.
- When an entry is wrong or stale (paths, components or values that no longer
  exist, a library behaviour that changed), correct it, or delete it with the
  reason in the commit if the problem can no longer happen. Update its line in
  this index to match.
- When applying an entry, check its fix against the code as it is now before
  copying it. If it no longer fits, that is the moment to update it.
- Every file here is listed below and every listed file exists;
  `src/lib/testing/solution-archive.spec.ts` checks both.

## Entries

- [e2e-click-before-hydration.md](e2e-click-before-hydration.md): An e2e click, hover or form submit on a server-rendered page does nothing or posts natively → it landed before hydration; the `page` fixture waits for `html[data-hydrated]`, and a script-handled form also gets a server action.
- [svelte5-effect-self-reference-loop.md](svelte5-effect-self-reference-loop.md) — an `$effect` reads a piece of state, writes it back (even via an untracked call), and loops forever; freezes the tab, no console error until Svelte's depth guard fires.
- [unguarded-abort-signal-plumbing.md](unguarded-abort-signal-plumbing.md) — a mutation modal's `AbortSignal` is threaded through the UI state machine but silently dropped at the API-client call, so "cancel" doesn't cancel anything and the UI compensates by locking the user in instead.
- [raw-timestamp-rendered-without-formatting.md](raw-timestamp-rendered-without-formatting.md) — a raw ISO timestamp gets interpolated straight into UI text because there's no shared date-formatting utility to reach for instead.
- [series-tree-fork-silently-orphans-on-missing-migration-index.md](series-tree-fork-silently-orphans-on-missing-migration-index.md) — the series tree canvas shows a fork as a synthetic "external base" stub instead of connecting to the real parent series, because parent resolution goes through a partial `migration_id → series_id` index whose miss silently reattaches the child to a fabricated root.
- [series-canvas-renders-under-scoped-graph.md](series-canvas-renders-under-scoped-graph.md) — the canvas draws only fork edges even when the wire response carries chain edges, merge arcs, and conflict edges, because the paint layer is series-per-node while the wire is migration-per-node.
- [sibling-url-sync-effects-race-goto.md](sibling-url-sync-effects-race-goto.md) — two sibling `$effect`s each sync one URL param with its own `goto`; a single interaction changing both lands an intermediate URL missing a param, and the inbound effect reads the gap as a deselect, so the first click selects nothing and only the reclick sticks.
- [svelte-ondestroy-runs-during-ssr.md](svelte-ondestroy-runs-during-ssr.md) — a hard refresh 500s with `ReferenceError: document is not defined` because `onDestroy` (unlike `onMount`) also runs on the server after SSR render, so unguarded `document`/`window` teardown and construction-time fetches only break the reload path.
- [svelte5-rune-shadowed-by-local-state-binding.md](svelte5-rune-shadowed-by-local-state-binding.md) — `svelte-check` reports "Cannot use 'state' as a store" on `$state(...)` lines because a local binding named `state` makes the rune parse as a `$`-prefixed store subscription; rename the binding, never name locals `state`/`derived`/`effect`/`props` next to runes.
- [modal-close-aborts-embedded-async-flight.md](modal-close-aborts-embedded-async-flight.md) — an inner modal's dismiss guards hold yet the UI still vanishes mid-run, because the outer dialog's single `onclose` unmounts the panel and aborts the flight; plumb running state outward and guard the outer funnel.
- [sticky-headers-see-through-gaps-and-collision.md](sticky-headers-see-through-gaps-and-collision.md) — rows scroll visibly through gaps above stuck headers and column-head rows collide with section bars; fix with fixed-height bars from one CSS var, exact thead offsets, and full-bleed opaque bars covering the container padding strips.
- [portal-menu-invisible-behind-overlay.md](portal-menu-invisible-behind-overlay.md): a dropdown opens but no menu appears, or a sticky header covers an open drawer or sheet, because shadcn primitives ship a raw `z-50` beside the app's `--z-*` scale; the primitives take their layer from the scale and `z-layers.spec.ts` refuses raw layers.
- [native-datetime-clear-reselect-desync.md](native-datetime-clear-reselect-desync.md) — a controlled date/time/datetime-local input cleared to NULL can't be reselected, because one-way value binding desyncs from the DOM property; replace with an explicit selection-state component where every picker gesture commits a fresh value.
- [proxy-decoded-path-resolves-past-allowlist.md](proxy-decoded-path-resolves-past-allowlist.md): a proxied path passes the allowlist yet reaches `auth/` or `internal/`, because SvelteKit decodes the param and `fetch` reads `\` and `%2e%2e` as separators and dot segments; encode each segment after checking (`upstreamPath`).
- [auth-retry-refreshes-wrong-token-scope.md](auth-retry-refreshes-wrong-token-scope.md) — a persistent 401 that survives refresh but heals on workspace re-entry, because the auth-failure handler refreshes the account token while the failing request needs the workspace token, and the retry re-reads the stale cookie instead of using the minted token.

- [api-network-error-is-not-always-a-lost-connection.md](api-network-error-is-not-always-a-lost-connection.md): Sentry shows `network_error` or `Failed to fetch` with the user online → the browser reports a CORS rejection the same way: a preview origin the backend does not list, or a backend 500 that carries no CORS headers.
- [backend-schema-ahead-of-deployed-code.md](backend-schema-ahead-of-deployed-code.md): `column ... does not exist` and 500s or 404s right after a migration → the database moved on while the platform kept serving an older backend build.
- [client-validation-weaker-than-api-limits.md](client-validation-weaker-than-api-limits.md): a form fails with a generic error the person cannot fix → the client check is looser than the API's constraint (UTF-16 length, a missing max, an unchecked pattern or cross-field rule).
- [e2e-run-disturbed-by-concurrent-commands.md](e2e-run-disturbed-by-concurrent-commands.md): dozens of unrelated e2e tests time out part-way through a run → other heavy commands ran in the same checkout.
- [e2e-test-timeout-starves-topass-loop.md](e2e-test-timeout-starves-topass-loop.md): a `toPass` loop fails after a few attempts although the target is reachable by hand → the 30 s test timeout fires first because the preamble ate the budget; raise the test's own timeout.
- [hidden-breakpoint-element-skipped-by-sibling-list.md](hidden-breakpoint-element-skipped-by-sibling-list.md): an item is missing at some widths → two sections share one list and each assumes the other shows it, but one is hidden by a breakpoint.
- [keyed-each-duplicate-key-from-api-data.md](keyed-each-duplicate-key-from-api-data.md): the error view and `each_key_duplicate` in Sentry → a keyed `{#each}` uses an API value that repeats, or two pages return the same row.
- [nav-links-to-pages-that-do-not-exist.md](nav-links-to-pages-that-do-not-exist.md): a nav link opens the not-found page → the link list was written before the routes and no test checks that each link resolves.
- [overlay-input-not-focused-on-tap.md](overlay-input-not-focused-on-tap.md): an overlay opens but no keyboard → the input was not focusable during the tap, or an effect closed it inside the same `flushSync`.
- [stale-deploy-chunk-load-failure.md](stale-deploy-chunk-load-failure.md): "Failed to fetch dynamically imported module" after a deploy → an old tab asks for a removed hashed chunk and a failed preload is reported although nothing is shown.
- [superforms-novalidate-skips-client-check.md](superforms-novalidate-skips-client-check.md): a server-action superForm with client validators still posts an invalid form → superforms skips its check on a `novalidate` non-SPA form; run it in `onSubmit` with `checkBeforeSend`.
- [superforms-spa-form-defaults-and-blur-validation.md](superforms-spa-form-defaults-and-blur-validation.md): a superForm re-runs the page's load on submit, throws in a component test, or drops the first press of the send button → `SPA: true` keeps `applyAction` and `invalidateAll` on, and blur validation moves the button.
- [svelte-number-input-binding-type-coercion.md](svelte-number-input-binding-type-coercion.md): typing in a number input crashes the page → `bind:value` coerces to a number or null, so `.trim()` throws inside `$derived`.
- [svelte5-competing-effects-revert-bindable-state.md](svelte5-competing-effects-revert-bindable-state.md): clicks revert immediately → two effects sync a local `$state` and a `$bindable` prop and the first snaps state back.
- [sveltekit-3-handle-error-input-shape.md](sveltekit-3-handle-error-input-shape.md): a client `handleError` cannot read `status` and every 404 reaches Sentry → SvelteKit 3 passes `{ kind, error, event }`.
- [package-sideeffects-drop-build-output-imports.md](package-sideeffects-drop-build-output-imports.md): Wrangler warns `ignored-bare-import` → the app's `sideEffects` list also covers `.svelte-kit` output, so esbuild drops chunk imports from the worker; list `.svelte-kit/**`.
- [bits-child-snippet-props-spread-overrides-handler.md](bits-child-snippet-props-spread-overrides-handler.md): a handler inside a bits-ui `child` snippet never runs → `{...props}` written after it replaces it; spread first.
- [hidden-tooltip-swallows-escape.md](hidden-tooltip-swallows-escape.md): Escape does nothing the first time in a drawer or dialog → a tooltip mounted with `hidden` still opens on focus and takes the key; mount it only while it can show.
- [share-preview-shows-theme-script.md](share-preview-shows-theme-script.md): A link preview shows JavaScript instead of the page's words → no Open Graph tags, so the scraper read the inline theme script first; render `SiteMeta` and keep head scripts after it.
- [e2e-parallel-workers-share-mock-state.md](e2e-parallel-workers-share-mock-state.md): a writing e2e test fails one run in two with a 404 → two Playwright workers reset and edit the one stateful mock at once; run one worker.
- [e2e-mock-socket-survives-reset.md](e2e-mock-socket-survives-reset.md): a realtime e2e test that waits for an open socket and emits times out rarely in a multi-file run → the previous test's socket was still in the mock's hub; `/__mock/reset` drops every socket.
- [windowed-total-lost-on-page-eviction.md](windowed-total-lost-on-page-eviction.md): a sparse grid flashes a skeleton and jumps to the top mid-scroll → its `total` came only from held pages and eviction dropped them all; keep the last known total until the shape changes.
- [synthetic-pagehide-stops-msw-worker.md](synthetic-pagehide-stops-msw-worker.md): browser specs after one that dispatched `pagehide` fail with unanswered requests, order-dependent → msw's worker client stops on pagehide; call the listener directly, and prove `keepalive` at the API layer.
- [msw-static-path-shadowed-by-param-route.md](msw-static-path-shadowed-by-param-route.md): a mocked fixed path (`/notifications/trash`) answers like its sibling → an earlier handler with a path parameter matched it first; register the fixed path first.
- [mock-fixed-path-shadowed-by-parameterised-route.md](mock-fixed-path-shadowed-by-parameterised-route.md): a mock endpoint under a fixed path 404s because an earlier MSW handler's parameterised route matches the fixed segment first.
- [secret-url-copied-into-page-meta.md](secret-url-copied-into-page-meta.md): a token-bearing path (`/share/<token>`) shows up in `canonical` and `og:url` → the shared `SiteMeta` writes the page URL into the head; token pages set a plain title and `no-referrer` instead.
- [fixture-date-expires-with-the-clock.md](fixture-date-expires-with-the-clock.md): tests that passed yesterday fail today with no code change → a fixture's fixed `expires_at` has passed and the code rightly treats it as over; date such fields from `Date.now()`.
- [dialog-closed-mid-flight-keeps-stale-secret.md](dialog-closed-mid-flight-keeps-stale-secret.md): a create dialog closed with Esc mid-request reopens showing the old one-time link or key → the reset ran before the answer landed; refuse the close while the mutation is pending.
- [first-page-read-as-whole-list.md](first-page-read-as-whole-list.md): "all conform" or "none found" is wrong for a large workspace → the first page of a paginated list was judged as the whole list; carry `total` and say what was not checked.
- [effect-keyed-on-object-restarts-timer.md](effect-keyed-on-object-restarts-timer.md): a poll never gives up, or a heartbeat beats again on every page change → the `$effect` owning the timer reads an object (`connection`, `params`) that is replaced on each read or navigation; key it on `$derived` ids.
- [layout-shift-between-press-and-release-retargets-click.md](layout-shift-between-press-and-release-retargets-click.md): a header click does nothing in a full browser-spec run but works alone → focus on mousedown grew a bar above it without the stylesheet, so the release hit another element; keep that bar's geometry inline.
- [mock-socket-frame-dropped-by-generated-schema.md](mock-socket-frame-dropped-by-generated-schema.md): a mock's socket frame arrives but nothing refetches → the generated schema refuses a field (`entity_id` must be 32 hex) and the socket drops the frame as invalid with no console line; emit what the contract says.
- [deferred-focus-after-unmount-derived-inert.md](deferred-focus-after-unmount-derived-inert.md): `derived_inert` after a menu item re-renders the table → a deferred focus frame or retry loop runs on the destroyed component; guard with an `alive` flag cleared on teardown and cancel the frame.
- [write-sent-with-newest-epoch-after-structure-change.md](write-sent-with-newest-epoch-after-structure-change.md): a row write planned on the old structure is accepted after a schema change → `grid.epochs` followed the latest `pk` read, so the write sent the new epoch; `epochs` is `null` once the structure changed, and every write path checks it.
- [superseded-lock-claim-orphans-hold.md](superseded-lock-claim-orphans-hold.md): a row stays "being edited" for 30 s after you moved on → a claim answered after a later one was dropped without a release, and its caller read the newer state as its own; release a superseded hold and return `superseded`.
- [panel-remounts-across-phone-breakpoint.md](panel-remounts-across-phone-breakpoint.md): an open slide panel's draft resets after a resize, rotation or full-page screenshot → the host rendered the content inside both the aside and the phone sheet, so crossing the breakpoint remounted it; render it once and move its node with an attachment.
- [async-beforeeach-before-handlers.md](async-beforeeach-before-handlers.md): a browser spec reports an unhandled request its own handlers cover → `beforeEach` awaited a step (a resize) before `worker.use`, and the previous test's still-mounted fixture fetched in the gap; install handlers first.
- [editor-swap-blanks-panel.md](editor-swap-blanks-panel.md): a second editor opened from the same tab shows an empty panel → the first editor's `onClose` ran after the state named the second and cleared it; clear only when `host.current.content` is no longer the tab's snippet.
- [spec-ends-with-work-in-flight.md](spec-ends-with-work-in-flight.md): browser specs pass but parallel runs log unhandled requests the specs do mock, and "wrapDynamicImport" → the last component outlived `resetHandlers()`, and the origin-wide Web Lock queued one file's session refresh behind another's; unmount in `afterEach` and give each file a page-local lock.
- [svelte-flow-edges-drawn-after-measure.md](svelte-flow-edges-drawn-after-measure.md): a diagram spec now and then reads an edge path as `undefined` → Svelte Flow draws edges only after it measures the nodes, which can land after the nodes show; poll edge geometry with `expect.poll`.
- [confirm-sends-live-value-not-previewed-one.md](confirm-sends-live-value-not-previewed-one.md): a schema change applies past `STALE_SCHEMA`, or confirms a cascade nobody previewed → the submit read the page's live epoch or a component's live state instead of what the preview was made with; pin it at preview and read only `body` in `send`.
- [msw-body-captured-before-mutation-onsuccess.md](msw-body-captured-before-mutation-onsuccess.md): a spec asserting a mutation's `onSuccess` side effect in the same tick as the MSW body capture flakes → the handler runs before TanStack calls `onSuccess`; poll for the side effect itself.
- [range-deletion-by-stale-index-eats-surviving-code.md](range-deletion-by-stale-index-eats-surviving-code.md): a scripted bulk removal drops a block it was not asked to remove and leaves its body orphaned → ranges deleted by original index after later ranges were already removed; remove by keep-set instead.
- [virtualizer-scroll-container-without-inline-height.md](virtualizer-scroll-container-without-inline-height.md): a virtualised grid renders every row and freezes the tab in Vitest browser tests → class-only `overflow-auto`/`max-h-*` isn't loaded in isolated component tests, so TanStack Virtual measures the full `tbody` height and mounts all rows; set inline `style:overflow="auto"` and `style:max-height`.
- [confirm-token-rechallenge-swallowed-closes-dialog.md](confirm-token-rechallenge-swallowed-closes-dialog.md): confirming a mutation that returns a fresh confirmation challenge closes the dialog and wipes the new token → `onConfirm` resolved instead of throwing after calling `ask()`.
- [external-abort-leaves-controller-busy.md](external-abort-leaves-controller-busy.md): cancelling a query or explain via an external `AbortSignal` leaves the runner stuck in "running" or "loading" forever → abort handler returned early without resetting state.
- [unkeyed-route-workbench-cross-connection-leak.md](unkeyed-route-workbench-cross-connection-leak.md): switching connections reuses drafts, confirm tokens, SQL, or panel state from the previous connection → SvelteKit reuses the route component when only `[connectionId]` changes; wrap in `{#key connectionId}`.
