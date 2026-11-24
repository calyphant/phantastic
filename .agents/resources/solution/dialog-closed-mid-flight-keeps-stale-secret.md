---
name: dialog-closed-mid-flight-keeps-stale-secret
description: a create dialog closed with Esc or the overlay while its request runs reopens showing the previous one-time link or key, and the list never shows the new item → the close reset ran before the answer, which then landed on the closed dialog
tags: dialog, modal, escape, overlay, close, in flight, pending, one-time secret, invite link, api key, share link, reset effect, bind:open, onOpenChange, C25
---

**Symptom.** Found in review in three create dialogs (`InviteDialog`, `CreateShareLinkDialog`,
`CreateApiKeyDialog`): press Esc while the submit button reads "Sending…", and the dialog closes.
On the next open, it shows the invite link or API key from the request that was abandoned rather
than an empty form, and the API key list does not show the new key until something else
refetches it.

**Root cause.** Each dialog used `bind:open` straight on `Dialog.Root`, so Esc, the overlay, the X
and Cancel could close it at any time. Closing ran the reset: an `$effect` on `!open` (or
`onOpenChange(false)`) cleared the form and called `mutation.reset()`. `createIntentMutation.reset()`
does nothing while a flight is running, and nothing can cancel the server-side create anyway. The
pending `created = await mutation.submit(...)` then resolved after the reset and wrote the secret into
a closed dialog. The reset effect runs only on the change to closed, so nothing cleared it again.
In `CreateApiKeyDialog`, the list was refetched only when the dialog closed with a key shown, which
never happened. This differs from `modal-close-aborts-embedded-async-flight`: nothing unmounts here,
and the bug is a reset that runs before the answer arrives.

**Fix.** Refuse the close while the mutation is pending, at the one place every close path goes
through, and say why (C25):

```svelte
let blocked = $state(false);
const closeRefused = $derived(blocked && mutation.pending);
function setOpen(next: boolean) {
  if (!next && mutation.pending) { blocked = true; return; }
  blocked = false;
  open = next;
}
<Dialog.Root bind:open={() => open, setOpen}>
...
{#if closeRefused}<p role="status" data-testid="dialog-busy">{m.dialog_busy()}</p>{/if}
```

The answer then always lands on an open dialog, which shows the secret once and refetches the
list. `invite.svelte.spec.ts` ("stays open while the invite is in flight") holds the request on a
promise, presses Escape and expects the dialog and `dialog-busy`.

**Where it recurs.** Any `Dialog` or `Sheet` whose submit is a create or other non-idempotent write,
above all one that returns a value shown only once (tokens, keys, recovery codes). `ConfirmDialog`
is different on purpose: its `onConfirm` gets an `AbortSignal` and closing aborts the flight, which
is right only when the abort reaches `fetch` and the write can be abandoned.
