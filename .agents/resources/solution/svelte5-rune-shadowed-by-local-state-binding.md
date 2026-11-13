---
name: svelte5-rune-shadowed-by-local-state-binding
description: svelte-check reports Cannot use 'state' as a store on $state(...) lines because a local binding named state makes the rune parse as a store subscription
tags: svelte, svelte5, runes, state, store_rune_conflict, non_reactive_update, svelte-check, reactivity
---

## Symptom

Adding `let open = $state(false)` (or any `$state(...)` rune) to a `.svelte`
component that already declares a local binding named `state` produces a
cluster of contradictory diagnostics on the new lines:

- `Error: Cannot use 'state' as a store. 'state' needs to be an object with
  a subscribe method on it.`
- `Error: Untyped function calls may not accept type arguments.` (on
  `$state<Type>(...)`)
- `Warn: store_rune_conflict` — "looks like you're using the `$state`
  rune, but there is a local binding called `state`"
- `Warn: non_reactive_update` — "`open` is updated, but is not declared
  with `$state(...)`", pointing at the very line that declares it

The errors point at the new rune lines, so the instinct is to fix the
call — but the call is fine and nothing there can fix it.

## Root cause

Svelte's `$x` syntax is the store-subscription syntax: `$state` reads as
"subscribe to the local binding `state`". When a component has a local
named exactly `state` (e.g. `const state: SimulationPreviewState = ...`),
the compiler resolves `$state(...)` as a store subscription of that
binding instead of the `$state` rune. The rune never registers: no
reactivity is created (hence `non_reactive_update` on writes), and the
typechecker sees a store call (hence "Cannot use 'state' as a store").
`$derived`/`$effect` are unaffected unless colliding `derived`/`effect`
locals exist — which is why a file can use runes happily for months and
then break the moment one `$state` line is added next to a `state`
binding.

## Fix

Rename the local binding so no local is named `state` (this codebase
renamed `state` → `preview` in
`MigrationSimulationPreviewPanel.svelte`, which freed every `$state`,
`$derived`, and `$effect` in the file at once). Never name a local
`state`, `derived`, `effect`, or `props` in a component that uses runes.

## Where it recurs

Grep components that mix rune usage with a `state`-named binding:
`grep -rn "const state\|let state" src/lib/components --include=*.svelte`.
State-module consumers are the usual carriers
(`SimulationPreviewState`, `SaveChangeState`, `applyLeaseState`-style
bindings). Any new `$state` flag added to such a file (modal-open
booleans, tab selections, filter strings) will trip this.
