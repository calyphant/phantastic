# Known traps

Bugs found here that return in new shapes. Each has an archive entry in `.agents/resources/solution/`.

- Effect reads and writes the same state: freezes the tab (`svelte5-effect-self-reference-loop`).
- A local called `state` breaks the `$state` rune (`svelte5-rune-shadowed-by-local-state-binding`).
- `onDestroy` runs on the server: hard refresh 500s (`svelte-ondestroy-runs-during-ssr`).
- `AbortSignal` accepted by a state machine but dropped at the API call (`unguarded-abort-signal-plumbing`).
- Modal close unmounts a panel and aborts a running flight (`modal-close-aborts-embedded-async-flight`).
- Auth retry refreshes the wrong scope and resends the stale cookie (`auth-retry-refreshes-wrong-token-scope`).
- Two effects syncing URL params race `goto` (`sibling-url-sync-effects-race-goto`).
- Series tree: parent-index miss fabricates a root; canvas drops non-fork edges.
- Dropdown invisible behind drawer or modal (`portal-menu-invisible-behind-overlay`).
- Sticky headers see-through (`sticky-headers-see-through-gaps-and-collision`).
- Native datetime input cannot be reselected after clear (`native-datetime-clear-reselect-desync`).
- Raw ISO timestamp rendered (`raw-timestamp-rendered-without-formatting`).
- Running Vitest, Playwright and `pnpm check` in parallel in one checkout causes unrelated timeouts.
