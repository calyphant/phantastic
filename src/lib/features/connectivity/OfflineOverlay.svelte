<script lang="ts">
  import WifiOffIcon from "@lucide/svelte/icons/wifi-off";
  import { Portal } from "bits-ui";
  import { untrack } from "svelte";
  import { toast } from "svelte-sonner";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { m } from "#paraglide/messages.js";
  import type { Connectivity } from "./connectivity.svelte.ts";

  // While the site cannot be reached, the whole page stops: it is covered, everything behind it
  // is made inert, and nothing can be clicked or typed into. Nothing is unloaded either, so when
  // the connection returns the cover lifts and the person carries on exactly where they were:
  // open dialogs, typed text and scroll stay as they were, held calls go out, and reads refresh.
  // A short drop does not flash the cover.

  let { monitor }: { monitor: Connectivity } = $props();

  /** How long the site must stay unreachable before the page is covered. */
  const GRACE_MS = 1_000;

  const id = $props.id();
  let shown = $state(false);
  let root = $state<HTMLElement | null>(null);
  let heading = $state<HTMLElement | null>(null);

  $effect(() => {
    if (monitor.online) {
      if (untrack(() => shown)) toast.success(m.offline_back());
      shown = false;
      return;
    }
    const timer = setTimeout(() => (shown = true), GRACE_MS);
    return () => clearTimeout(timer);
  });

  // Everything outside the cover is inert while it shows, including what opens in a portal later.
  $effect(() => {
    if (!shown || !root) return;
    const cover = root;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const made: Element[] = [];
    const quiet = (element: Element) => {
      if (element.contains(cover) || element.hasAttribute("inert")) return;
      element.setAttribute("inert", "");
      made.push(element);
    };
    for (const element of document.body.children) quiet(element);
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) if (node instanceof Element) quiet(node);
      }
    });
    observer.observe(document.body, { childList: true });
    heading?.focus();
    return () => {
      observer.disconnect();
      for (const element of made) element.removeAttribute("inert");
      if (previous?.isConnected) previous.focus({ preventScroll: true });
    };
  });
</script>

{#if shown}
  <Portal>
    <div
      bind:this={root}
      class="fixed inset-0 z-(--z-blocking) grid place-items-center bg-background/80 p-4 backdrop-blur-sm"
      data-testid="offline-overlay"
    >
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="{id}-title"
        aria-describedby="{id}-body"
        class="flex w-full max-w-sm flex-col items-center gap-3 rounded-xl border bg-surface p-6 text-center shadow-(--elevation-lg)"
      >
        <WifiOffIcon class="size-8 text-text-secondary" aria-hidden="true" />
        <!-- Focused so a screen reader announces the cover; it is not a control, so no ring. -->
        <h2
          id="{id}-title"
          bind:this={heading}
          tabindex="-1"
          class="text-lg font-semibold focus:outline-none"
        >
          {m.offline_title()}
        </h2>
        <p id="{id}-body" class="text-sm text-text-secondary">
          {m.offline_body()}
          {m.offline_reload()}
        </p>
        <p role="status" class="text-xs text-text-secondary" data-testid="offline-status">
          {#if monitor.checking}
            {m.offline_checking()}
          {:else if monitor.gaveUp}
            {m.offline_gave_up()}
          {:else}
            {m.offline_auto()}
          {/if}
        </p>
        <Button
          variant="outline"
          disabled={monitor.checking}
          aria-busy={monitor.checking}
          onclick={() => void monitor.check()}
        >
          {m.offline_try()}
        </Button>
      </div>
    </div>
  </Portal>
{/if}
