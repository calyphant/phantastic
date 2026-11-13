---
name: modal-close-aborts-embedded-async-flight
description: locking an inner modal against dismiss does nothing because the outer dialog's single onclose unmounts the panel and aborts the in-flight request
tags: modal, dialog, dismiss, backdrop, escape, abort, unmount, onclose, simulation, nesting
---

## Symptom

User report, verbatim: "When I click run simulation, and it's running,
the modal still closes when I click the close button or click outside the
modal" — even though the visible (inner) inspector modal already funnels
backdrop, Escape, and both close buttons through a `requestClose()` that
no-ops while running. The guards are all present and correct, yet the
modal still vanishes mid-run.

## Root cause

Two nested dialogs, guards on the wrong layer. The page renders an outer
Series-details `ui/Modal` whose backdrop/Escape/close-button all funnel
through one `onclose` that deselects the series. Deselect unmounts the
operate panel, whose `onDestroy` calls `state.dispose()`, which aborts the
in-flight simulation fetch. The inner inspector modal never gets a say:
its whole subtree is unmounted. Debugging the inner modal's close paths
is a dead end — the component being dismissed is not the component doing
the closing.

A second, quieter instance of the same class: an `$effect` that closed the
inspector on every new `series` prop object also fired on same-id store
refreshes (new object identity, same series), nuking open UI for a data
change that invalidated nothing.

## Fix

- Plumb running state outward from the panel that owns the flight:
  `MigrationSimulationPreviewPanel` gained an optional `onRunningChange`
  fired from a transition-only effect (plain-`let` accumulator, untracked
  callback read, so the effect fires only on real transitions and never
  on its own bookkeeping), plus a final `false` from `onDestroy` so a
  host-side lock can never stick after unmount. `SeriesOperatePanel`
  forwards it as `onSimRunningChange`.
- Guard the outer funnel, not each button: the page's `handleCloseDetail`
  early-returns while running, which locks backdrop, Escape, and the
  close button together. `ui/Modal` needed no change — verify all its
  dismiss paths really share the one `onclose` before assuming otherwise.
- Key UI-teardown effects on stable ids, not object identity:
  `if (preview.snapshot.seriesId !== nextId) inspectorOpen = false`.

## Where it recurs

Any dialog hosting a component whose unmount aborts async work
(`AbortController` + `dispose()` in a state module, mutation modals,
save-change simulate flows). When a "don't close while busy" guard
provably holds and the UI still dismisses, look one layer out for the
component that actually unmounts. Also check URL-sync/back-button paths:
they bypass `onclose` funnels by design (navigation intent), so only
guard the in-app dismiss paths.
