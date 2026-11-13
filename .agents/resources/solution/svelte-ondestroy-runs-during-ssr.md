---
name: svelte-ondestroy-runs-during-ssr
description: hard refresh 500s with ReferenceError document is not defined from an unguarded onDestroy
tags: ssr, document, window, onDestroy, onMount, 500, refresh, sveltekit, browser
---

## Symptom

Full-page refresh (F12 shows a `document` navigation with `x-sveltekit-page: true`
returning `500 Internal Server Error`) while client-side navigation to the same
route works fine. Dev terminal shows:

```text
ReferenceError: document is not defined
    at .../connections/[connectionId]/+layout.svelte:202:5
```

## Root cause

In Svelte 5 SSR, `onMount` is client-only but `onDestroy` **also runs on the
server** after the render pass, to clean up subscriptions created during
render. Any bare `document`/`window` access inside `onDestroy` (or inside a
function it calls) throws during SSR and SvelteKit turns it into a 500 —
while client nav never runs the server path, so it stays green. `$effect`
is client-only and `onMount` return-cleanups are client-only, which makes the
unguarded `onDestroy` easy to miss in review.

A second, silent half of the same shape: stores that fetch at construction
(`triggerLoad(true)`, `poller.start()` at component init) also run on the
server, where `readAccessToken()` is `null` because cookies live on
`document`. The SSR render then hydrates an error snapshot even after the
crash is fixed.

## Fix

- Guard every `document`/`window` touch in layout teardown:
  `if (typeof document !== "undefined") …`, matching the existing
  `typeof window === "undefined"` guards in `schema/+page.svelte` and the
  `domVisibilitySource` shim in `apply-status-poller.svelte.ts`.
- Gate timer arming and cookie-backed fetches with `browser` from
  `$app/environment` (`$effect` bodies, `startHeartbeat`,
  baseline-polling setup).
- Move listener cleanup into the `onMount` return (client-only by
  construction) and keep `onDestroy` as a guarded backstop.
- Move fetch-firing starts (`poller.start()`) from component init into
  `onMount`.
- Re-fetch on mount when the hydrated snapshot is an error (SSR ran
  tokenless): `onMount(() => { if (list/tree status === "error")
state.refresh(); })` — a no-op on plain client nav, where the initial
  load is already in flight.

## Where it recurs

- Every `onDestroy` under `src/routes/(app)/w/**/connections/**` that
  touches `document`/`window` — grep `onDestroy` + `document\.|window\.`.
- Every `*.svelte.ts` store that fetches at construction and is
  instantiated from a route (`series-state`, `timeline-state`,
  `approval-queue-state`): SSR hydrates their failure state, so each page
  needs the mount-time retry until construction itself is browser-gated.
- `migrations/+layout.svelte`-style top-level `poller.start()` calls that
  fire `fetch` during the SSR render (also trips SvelteKit's eager-fetch
  warning).
