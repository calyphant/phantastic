<script lang="ts">
  import LoaderCircleIcon from "@lucide/svelte/icons/loader-circle";
  import { untrack, type Snippet } from "svelte";
  import * as AlertDialog from "#lib/components/ui/alert-dialog/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";

  // One confirmation for every irreversible or costly action (F8). It names what is acted on and
  // what will happen, puts the action last in reading order, and opens on Cancel so a stray Enter
  // never confirms. The work runs through `onConfirm` here, so a second click cannot send it twice
  // and closing the dialog cancels it. Work the server cannot take back once it is sent (a delete
  // whose request has left) passes `cancellable={false}`: the dialog then holds until it settles and
  // says why, because a Cancel that changes nothing would be a lie (C15).

  let {
    open = $bindable(false),
    title,
    target,
    consequence,
    confirmLabel,
    destructive = true,
    confirmDisabled = false,
    cancellable = true,
    initialFocus,
    onConfirm,
    children,
  }: {
    open?: boolean;
    /** The question, such as "Delete this backup?". */
    title: string;
    /** The name of what is acted on, shown as written (a table, a member, a key). */
    target: string;
    /** What happens, and what cannot be undone. */
    consequence: string;
    confirmLabel: string;
    /** A destructive action takes the danger style. */
    destructive?: boolean;
    /** Holds the action back, for a step the caller adds (a typed name, an expired token). */
    confirmDisabled?: boolean;
    /**
     * Whether closing the dialog can stop the work. `false` when `onConfirm` cannot pass the
     * signal on to its request: Cancel, Escape and outside clicks then do nothing until it settles.
     */
    cancellable?: boolean;
    /** What takes focus on open instead of Cancel, when it is safe (a field that gates the action). */
    initialFocus?: () => HTMLElement | null | undefined;
    /**
     * The work. The dialog closes when it resolves and stays open when it throws, so the caller
     * can show why inside `children`. The signal aborts when the dialog closes first.
     */
    onConfirm: (signal: AbortSignal) => Promise<void> | void;
    /** More to say before the action: affected objects, a typed field, an error. */
    children?: Snippet;
  } = $props();

  let cancel = $state<HTMLButtonElement | null>(null);
  let flight = $state<AbortController | null>(null);
  const busy = $derived(flight !== null);
  // Work that cannot be stopped holds the dialog open until it settles (C15, C25).
  const locked = $derived(busy && !cancellable);

  const getOpen = () => open;
  function setOpen(next: boolean) {
    if (!next && locked) return;
    open = next;
  }

  async function confirm() {
    if (flight || confirmDisabled) return;
    const controller = new AbortController();
    flight = controller;
    try {
      await onConfirm(controller.signal);
      if (!controller.signal.aborted) open = false;
    } catch {
      // The caller owns the failure and shows it; the dialog only stays open for it.
    } finally {
      if (flight === controller) flight = null;
    }
  }

  $effect(() => {
    if (open) return;
    // Closing, by Cancel, Escape or the caller, abandons the work in flight: its answer must not
    // act on a dialog nobody sees.
    untrack(() => {
      flight?.abort();
      flight = null;
    });
  });
</script>

<AlertDialog.Root bind:open={getOpen, setOpen}>
  <AlertDialog.Content
    onOpenAutoFocus={(event) => {
      event.preventDefault();
      (initialFocus?.() ?? cancel)?.focus();
    }}
  >
    <AlertDialog.Header>
      <AlertDialog.Title>{title}</AlertDialog.Title>
      <AlertDialog.Description class="space-y-2">
        <span class="block font-mono font-medium break-all text-foreground" data-slot="target">
          {target}
        </span>
        <span class="block">{consequence}</span>
      </AlertDialog.Description>
    </AlertDialog.Header>
    {@render children?.()}
    {#if locked}
      <p role="status" class="text-sm text-text-secondary" data-testid="confirm-locked">
        {m.confirm_cannot_stop()}
      </p>
    {/if}
    <AlertDialog.Footer>
      <AlertDialog.Cancel bind:ref={cancel} disabled={locked}
        >{m.confirm_cancel()}</AlertDialog.Cancel
      >
      <Button
        variant={destructive ? "destructive" : "default"}
        disabled={confirmDisabled || busy}
        aria-busy={busy}
        onclick={confirm}
      >
        {#if busy}
          <LoaderCircleIcon class="animate-spin" aria-hidden="true" />
        {/if}
        {confirmLabel}
      </Button>
    </AlertDialog.Footer>
  </AlertDialog.Content>
</AlertDialog.Root>
