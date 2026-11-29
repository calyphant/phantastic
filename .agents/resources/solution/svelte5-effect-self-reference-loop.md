---
name: svelte5-effect-self-reference-loop
description: A Svelte 5 $effect reads part of its own component/module state, feeds it into a setter, and the setter's write re-triggers the same effect — infinite reactive loop, freezes the tab.
tags: svelte, runes, effect, untrack, infinite loop, hang, freeze, reactive loop, self-referential, state
---

## Symptom

A page or modal hangs the instant it mounts. No console error (or a delayed
`effect_update_depth_exceeded` if Svelte's own guard catches it first), no
network requests visibly completing, UI totally unresponsive until a hard
refresh. Easy to misdiagnose as "the network call is hanging," because a
loading skeleton or a "submitting" state gets stuck forever and there's
nothing else to look at.

## Root cause

```svelte
$effect(() => {
  const next = someExternalProp;                              // (A) tracked read, fine
  const combined = { ...x, y: something.snapshot.field };      // (B) tracked read of OWN output
  untrack(() => moduleState.setSomething(combined));           // (C) write
});
```

Two independent ways this happens — both seen in this codebase in the same
debugging session:

1. **The outer effect reads its own downstream state directly** (line B
   above, outside any `untrack`), then writes it back via the setter.
   Wrapping the *call* in `untrack()` does nothing for a read that already
   happened *before* the `untrack()` boundary — the effect already depends
   on that field from line B, and nothing shields it.

2. **The setter itself reads and reassigns state internally**, and the call
   to the setter is not wrapped in `untrack()` at all. Any `$state` read
   inside the setter (e.g. `{ ...snapshot, x: next }`) executes inside the
   still-active effect context, so it is tracked as a dependency of the
   outer effect — even though it's textually inside a different function.
   `untrack` boundaries are dynamic (call-stack scoped), not lexical.

In both cases, the setter reassigns the state object to a **new reference**
every call (object spread), which Svelte treats as "changed" regardless of
whether any individual field's value actually differs. The effect's own
write flips its own tracked dependency, so Svelte reschedules the same
effect. Forever, until something else breaks the tab or Svelte's depth guard
throws.

## Fix

- If the effect reads a field it's about to feed straight back into the same
  module (case 1): stop reading it. Don't round-trip a value the module
  already owns internally — only pass in fields the effect's own scope
  actually owns. (This was the fix for the top-level migrations timeline
  page: the effect was reading back `applying`, a field only the state
  module itself ever writes via its own poller-driven setter.)
- If the setter call itself needs shielding (case 2): wrap the **entire
  call** in `untrack()`, not just part of it — `untrack(() => state.setX(next))`.
  (This was the fix for three separate confirmation modals that fed a
  `applyLeaseState` prop into `state.setApplyLeaseState(next)` unshielded.)
- Do not "fix" this by adding an equality guard inside the setter as the
  *primary* fix — that patches every future caller's mistake at the setter
  instead of the actual bug at the call site, and hides the real lesson. An
  equality guard is still reasonable defense-in-depth on a shared setter,
  just not the fix itself.

## Where it recurs

Grep for `$effect` blocks that call `state.set*` / `*.set[A-Z]…` without an
enclosing `untrack(...)`. Every such call executes inside the tracked
context of the surrounding effect — the callee being a separate function or
module does not create a shielding boundary on its own.

A code comment claiming a setter is "guarded by a shallow-equals check
inside the state module," or that an effect is "one-way, snapshot reads
never re-fire it," is not evidence the guard exists — verify the setter's
actual body. Two of the three affected modals in this codebase carried
exactly that kind of comment next to the unguarded call.

Correct existing examples to pattern-match against: `MigrationValidationPanel.svelte`
and `MigrationSimulationPreviewPanel.svelte`, both of which already wrap the
setter call in `untrack(...)`.
- **A one-shot "on open" effect that calls an async loader** (Phase 4 delete
  dialogs, `DeleteRowDialog` and `BulkDeleteDialog`). The effect meant to run
  only when `open` turns true called `preview()`, whose synchronous part read
  `cascade` and the rows. That made the effect depend on them, so ticking
  "Also delete rows that reference it" re-ran the effect, which set `cascade`
  back to `false` and previewed twice. No loop and no error: the checkbox just
  would not stay on. Fix: read `open` in the effect and run the rest in
  `untrack(() => { ...; void preview(); })`. Look for it in any effect that
  calls a function doing work "when shown".
