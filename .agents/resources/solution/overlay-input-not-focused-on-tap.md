---
name: overlay-input-not-focused-on-tap
description: tapping a trigger opens an overlay but the keyboard does not come up (input not focused) → the input was not focusable at the moment of the tap (lazy-loaded, inert, hidden by a transition) or an effect closed the overlay inside the same flushSync
tags: focus, ios, keyboard, overlay, dialog, search, flushSync, inert, visibility, transition, pushState, effect, lazy
---

# The input is not focused when an overlay opens from a tap

## Symptom

Tapping a search or command trigger opens the overlay, but the input is not focused. On a phone the keyboard stays down and the user must tap again. In Playwright, `expect(input).toBeFocused()` fails.

## Root cause

iOS only opens the keyboard when `focus()` runs inside the tap's own task. Three things break that:

1. The input does not exist yet (lazy-loaded) or is `inert` or `visibility: hidden` until a transition ends.
2. Focus is moved from an effect or a timer, which runs after the tap's task.
3. `flushSync` runs effects too. An effect meant for "Back closed the overlay" (`if (open && !page.state.searchOpen) open = false`) ran before `pushState` had added the history entry, saw none, and closed the overlay at once.

## Fix

In the open handler: `flushSync(() => (open = true))`, then `input.focus({ preventScroll: true })`, then `pushState("", { searchOpen: true })`. Render the input eagerly, keep it focusable at tap time, and make the "closed by Back" effect depend on the history entry, not on the flag alone.

## Where it recurs

Any dialog or sheet whose first job is typing: a command palette, a rename dialog, an invite-by-email field, an OTP dialog. Check that the input exists, is not `inert` at tap time, and that no effect can close the overlay during the open handler.
