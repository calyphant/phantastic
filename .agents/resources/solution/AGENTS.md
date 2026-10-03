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

## Entries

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
- [portal-menu-invisible-behind-overlay.md](portal-menu-invisible-behind-overlay.md) — a dropdown trigger works and clicks register but no menu visibly appears, because the portaled menu renders at z-50 under the drawer (500) / modal backdrop (400); override the content z above the top overlay.
- [native-datetime-clear-reselect-desync.md](native-datetime-clear-reselect-desync.md) — a controlled date/time/datetime-local input cleared to NULL can't be reselected, because one-way value binding desyncs from the DOM property; replace with an explicit selection-state component where every picker gesture commits a fresh value.
- [auth-retry-refreshes-wrong-token-scope.md](auth-retry-refreshes-wrong-token-scope.md) — a persistent 401 that survives refresh but heals on workspace re-entry, because the auth-failure handler refreshes the account token while the failing request needs the workspace token, and the retry re-reads the stale cookie instead of using the minted token.
