# Lens: Svelte, state and lifecycle

Rules: C15, C16, C18 to C23, A6. Skills: `svelte-core-bestpractices`, `realtime-streams`.

Check:
- Runes only. `export let`, `$:`, `on:`, `writable` are C20 findings.
- `$effect` reads state it also writes (loop), copies state (use `$derived`), or opens something without returning cleanup.
- A local named `state`, `derived`, `effect` or `props` (C21).
- `onDestroy` or construction-time code touching `window`, `document` or starting a fetch (C19).
- Two sibling effects each calling `goto` for one URL param (race).
- Subscriptions: scope filter, single listener, teardown, bounded reconnect (C18).
- `AbortSignal` reaches `fetch` (C15); polling has a bound and a visible timeout (C16).
- Module-level mutable state in server code (C23).
- Competing effects reverting a `$bindable` value.

Do not flag: `$effect` that syncs with DOM, timers, observers or a canvas.
