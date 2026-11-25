---
name: effect-keyed-on-object-restarts-timer
description: a poll never gives up, or a heartbeat beats again on every page change → the `$effect` that owns the timer reads a whole object (`connection`, `params`) that is replaced on each read or navigation, so it tears down and restarts
tags: effect, $effect, poll, deadline, timer, heartbeat, params, restart, setQueryData, structural sharing, derived, primitive, C16, D5
---

**Symptom.** Found in the PR #52 review, both proven in a browser. The baseline panel's fallback
poll has a 2-minute deadline and a "will notify" state; with the record changing between reads
(a `last_connected_at` update) the poll made 12 reads and never gave up (3 reads and a give-up when
the record stayed the same). The connection layout's heartbeat sent 3 beats in 6 seconds when
moving overview → settings → overview, one per page, instead of one per 4 minutes.

**Root cause.** The effect that starts the timer read `connection.workspace_id` and
`connection.id` (BaselinePanel) or `params.workspaceId` and `params.connectionId` (the layout).
Svelte tracks the object signal, not just the strings: a prop holding query data is a new object
every time the poll's own read is stored with `setQueryData` (TanStack's structural sharing keeps
the reference only when nothing changed), and SvelteKit hands the layout a new `params` object on
every navigation. Each new object reruns the effect, whose teardown stops the timer and whose body
starts a fresh one, with a new deadline and an immediate first read or beat. The code reads fine
once, and the unit specs pass, because they never replace the object.

**Fix.** Read the identity into `$derived` primitives first and key the effect on those. A derived
string only notifies when its value changes, so a new object with the same ids leaves the effect
alone:

```ts
const workspaceId = $derived(connection.workspace_id);
const connectionId = $derived(connection.id);
$effect(() => {
  if (!inFlight) return; // also a derived boolean
  const stop = createPoll(/* uses workspaceId, connectionId */).start();
  return stop;
});
```

Applied in `src/lib/features/connections/overview/BaselinePanel.svelte` and
`src/routes/w/[workspaceId]/c/[connectionId]/+layout.svelte`; the e2e cases are "the poll keeps
its two-minute limit while the record changes under it" and "moving between a connection's pages
sends no extra heartbeat" in `e2e/overview.e2e.ts`.

**Where it recurs.** Any `$effect` that opens a timer, poll, socket, stream or listener and reads a
query-backed prop, `page`, `params` or `data` directly: SSE readers keyed on a job object, socket
subscriptions keyed on `data.workspace`, countdowns keyed on a record. The same shape breaks a form
draft copied into `$state` once (it goes stale instead of restarting); see `createDraft` in
`src/lib/features/connections/settings/draft.svelte.ts`.
