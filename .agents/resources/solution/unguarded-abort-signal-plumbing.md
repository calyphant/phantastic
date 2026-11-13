---
name: unguarded-abort-signal-plumbing
description: A mutation confirmation modal threads an AbortSignal through its state machine for cancel-ability, but the API client method it calls doesn't accept a signal — cancel becomes fake, so the UI "solves" it by locking Close/Cancel during submit instead.
tags: abort, abortcontroller, signal, cancel, fetch, modal, lockout, submitting, hang, disabled
---

## Symptom

A confirmation modal (apply / rollback / delete / apply-all style) gets stuck
in a "submitting…" state under load or backend latency, and the backdrop
click, close (X) button, and Cancel button all do nothing. The only way out
is a hard refresh.

## Root cause

The modal's state module (`*-confirmation-state.svelte.ts`) is usually
written correctly on its own: `submit()` creates an `AbortController`, passes
`controller.signal` to the injected `fetch` function, and `cancel()` /
`dispose()` abort that controller and guard every async continuation against
writing into a torn-down snapshot (`if (disposed || signal.aborted) return`).
That part is fine and is not the bug.

The break is one layer up, at the call site that wires the injected `fetch`:

```ts
fetch={async (id, migId, signal) => {
  const result = await api.engine.migrations.rollback(id, migId); // signal dropped!
  if (signal.aborted) throw new DOMException("aborted", "AbortError");
  return result;
}}
```

The underlying API client method (`rollback`, `apply`, `delete`, `applyAll`
in this case) never had an `AbortSignal` parameter in its signature at all —
only sibling methods like `validate`/`create` did. So the signal reaches the
wrapper closure but never reaches the real `fetch()` call inside the API
client; aborting the controller does nothing to the actual in-flight HTTP
request. Whoever hit this before "fixed" it by disabling every close path
while `phase.kind === "submitting"`, on the reasoning that closing while a
mutation might still land server-side felt unsafe — treating the symptom
(an unsafe-feeling close) instead of the cause (fake cancellation).

## Fix

1. Add `signal?: AbortSignal` to every mutation method on the API client that
   a cancellable modal depends on, and forward it into the underlying
   `client.request(..., { signal })` call — mirror whichever sibling method
   on the same client already does this correctly.
2. Update the wrapper closure at the call site to pass the signal straight
   into the real API call instead of awaiting an uncancellable request and
   checking `.aborted` afterward.
3. Remove the `disabled={phase.kind === "submitting"}` gates on
   backdrop-click, the X button, and Cancel. Once the abort is real, the
   state module's existing `cancel()` / `dispose()` guards make closing
   mid-request safe on their own — the late response is either genuinely
   aborted by the browser or silently dropped by the `disposed` check.

## Where it recurs

Any modal built on the `create*ConfirmationState` pattern in
`$lib/stores/migrations/`. Before assuming a "hang" on one of these is a real
backend/network issue, grep the relevant `$lib/api/engine/*.ts` file for
methods missing a `signal?: AbortSignal` parameter that a confirmation modal
depends on — a modal wired to a signal-less method will always look "stuck"
under real latency, regardless of how correct its own cancel logic is.
