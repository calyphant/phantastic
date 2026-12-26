---
name: confirm-token-rechallenge-swallowed-closes-dialog
description: confirming a mutation that returns a fresh confirmation challenge closes the dialog and wipes the new token → onConfirm resolved instead of throwing after calling ask()
tags: confirm-token, dialog, rechallenge, CONFIRMATION_INVALID, onConfirm, AiSchemaChangeView
---

## Symptom

When confirming a gated mutation returns a second challenge (for example `CONFIRMATION_INVALID` or `needs_confirmation` with a fresh `confirm_token`), the dialog flashes and closes immediately instead of staying open with the new challenge and expired notice, and the fresh token is lost.

## Root cause

`ConfirmTokenDialog` treats a resolved `onConfirm` promise as success: it closes the dialog and clears the held challenge (`hold.clear()`). When the caller invokes `dialog.ask(freshChallenge, { reopened: true })` and returns normally, the dialog's completion path runs right after `ask()` and immediately dismisses the freshly opened challenge.

## Fix

In `onConfirm`, throw after calling `dialog.ask(freshChallenge, { reopened: true })` (and when displaying a recoverable refusal inside the dialog) so `ConfirmTokenDialog` keeps the dialog open and preserves the fresh token and notice. Forward the dialog's `AbortSignal` into the mutation call so cancelling while pending aborts the request.

## Where it recurs

- `src/lib/features/ai/AiSchemaChangeView.svelte` (`register`)
- `src/lib/features/sql-editor/SqlWorkbench.svelte` (run and explain confirm handlers)
- Any caller of `ConfirmTokenDialog.svelte` that can receive a fresh confirmation challenge or inline error from a confirm submission.
