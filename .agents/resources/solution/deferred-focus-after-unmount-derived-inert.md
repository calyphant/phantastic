---
name: deferred-focus-after-unmount-derived-inert
description: Svelte warns derived_inert ("Reading a derived belonging to a now-destroyed effect") after a menu item re-renders its table; a requestAnimationFrame or async focus loop queued by the component runs after the component is destroyed and reads its deriveds.
tags: svelte, derived_inert, requestAnimationFrame, focus, onCloseAutoFocus, context menu, unmount, teardown, async, stale
---

## Symptom

A console line `[svelte] derived_inert` with no failing test, in a spec that picks "Filter by this
value" from the grid's right-click menu. Svelte's warning names no component, and a stack taken
from `console.warn` ends inside the compiled `DataTable.svelte`, in the menu's
`onCloseAutoFocus` callback.

## Root cause

`ContextMenu.Content`'s `onCloseAutoFocus` in `DataTable.svelte` puts focus back on the cell one
frame later (`requestAnimationFrame`), and `focusCell` retries over later frames until the row is
drawn. Picking a filter makes the Grid render a new DataTable for the new window, so the old
instance is destroyed before that frame runs. The callback then reads `activeCell` and
`scroller`, deriveds and state owned by the destroyed component.

## Fix

Give the component an `alive` flag, cleared in a teardown `$effect(() => () => { ... })` that
also cancels the stored frame id (`refocusFrame`). Every deferred path checks it: the
`onCloseAutoFocus` frame, the start of `focusCell`, and each retry in its loop after the awaited
frame. To find which read fires, copy the spec to a temporary file that wraps `console.warn`,
match `DataTable\.svelte:(\d+):(\d+)` in `new Error().stack`, and fetch the transformed module
from the Vitest server to print that line.

## Where it recurs

- Any `requestAnimationFrame`, `setTimeout` or `await` chain started by an event handler that
  reads component state when it resumes: menus, dialogs returning focus, scroll-then-focus loops.
- Handlers that trigger a re-render of their own host (filters, sort, refetch) are the usual way
  the host disappears before the deferred work lands.
