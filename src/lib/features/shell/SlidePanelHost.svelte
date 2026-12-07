<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { tick } from "svelte";
  import type { Attachment } from "svelte/attachments";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import * as Sheet from "#lib/components/ui/sheet/index.ts";
  import { IsMobile } from "#lib/hooks/is-mobile.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { PanelHost } from "./panel.svelte.ts";

  // The docked panel on the right (F1). On a wide screen it sits beside the page and pushes it
  // narrower, so the page stays usable; on a phone it is a bottom sheet (task 7). Focus moves to
  // the panel when it opens and goes back to what opened it when it closes.

  let { host }: { host: PanelHost } = $props();

  const phone = new IsMobile();
  let heading = $state<HTMLElement | null>(null);
  let opener: HTMLElement | null = null;
  let aside = $state<HTMLElement | null>(null);
  let fitted = $state<string | undefined>(undefined);

  // The docked panel holds still while the page moves: it sticks under the shell's header (h-12)
  // and runs to the bottom of the window, never past it. Sized to the whole window, it sat below
  // the header and banners and made the page taller than the window, so its Save row started off
  // screen and focus moving into it (a conflict, a refused field) scrolled the whole page. Its own
  // body scrolls instead. Banners come and go and the page scrolls, so both refit it.
  $effect(() => {
    if (!aside) return;
    const element = aside;
    const fit = () => {
      const top = Math.max(0, element.getBoundingClientRect().top);
      fitted = `${Math.max(0, Math.floor(window.innerHeight - top))}px`;
    };
    fit();
    // Fitting changes the body's height, which the observer is watching: done in the next frame,
    // not inside the observer's own callback, so the browser never reports a resize loop.
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    const observer = new ResizeObserver(later);
    observer.observe(document.body);
    window.addEventListener("resize", later);
    window.addEventListener("scroll", later, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", later);
      window.removeEventListener("scroll", later);
    };
  });
  // The content renders once, in `park`, and its node moves into whichever frame shows it: the
  // docked aside or the phone sheet. Rendered inside each frame, it remounted whenever the window
  // crossed the phone breakpoint (a resize, a rotation, a full-page screenshot), and the remount
  // threw away an open editor's draft.
  let park = $state<HTMLElement | null>(null);
  let content = $state<HTMLElement | null>(null);
  const adopt: Attachment<HTMLElement> = (slot) => {
    const node = content;
    if (!node) return;
    slot.appendChild(node);
    return () => {
      // The other frame may have taken it already when both switch in one update.
      // eslint-disable-next-line svelte/no-dom-manipulating -- the node moves whole; Svelte's blocks sit inside it
      if (node.parentNode === slot) park?.appendChild(node);
    };
  };

  let shownId: string | null = null;

  $effect(() => {
    const id = host.current?.id ?? null;
    if (id === shownId) return;
    const wasOpen = shownId !== null;
    shownId = id;
    if (id !== null && !wasOpen) {
      opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    if (id !== null) {
      void tick().then(() => heading?.focus());
    } else if (wasOpen) {
      opener?.focus();
      opener = null;
    }
  });
</script>

<div hidden bind:this={park}>
  <div class="contents" bind:this={content}>
    {#if host.current}
      {@render host.current.content()}
    {/if}
  </div>
</div>

{#if phone.current}
  <Sheet.Root bind:open={() => host.current !== null, (open) => (open ? undefined : host.close())}>
    <Sheet.Content side="bottom" class="max-h-[85svh] overflow-y-auto">
      {#if host.current}
        <Sheet.Header>
          <Sheet.Title>{host.current.title}</Sheet.Title>
          {#if host.current.description}
            <Sheet.Description>{host.current.description}</Sheet.Description>
          {/if}
        </Sheet.Header>
        <div class="px-4 pb-4" {@attach adopt}></div>
      {/if}
    </Sheet.Content>
  </Sheet.Root>
{:else if host.current}
  <aside
    aria-labelledby="slide-panel-title"
    data-slot="slide-panel"
    bind:this={aside}
    style:height={fitted}
    class={[
      "sticky top-12 flex h-[calc(100svh-3rem)] shrink-0 flex-col self-start border-l bg-surface",
      host.current.size === "wide" ? "w-[min(44rem,55vw)]" : "w-96",
    ]}
  >
    <header class="flex items-start gap-2 border-b px-4 py-3">
      <div class="min-w-0 flex-1">
        <h2
          id="slide-panel-title"
          bind:this={heading}
          tabindex="-1"
          class="truncate font-semibold outline-none"
        >
          {host.current.title}
        </h2>
        {#if host.current.description}
          <p class="text-sm text-muted-foreground">{host.current.description}</p>
        {/if}
      </div>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={m.shell_panel_close()}
        onclick={() => host.close()}
      >
        <XIcon aria-hidden="true" />
      </Button>
    </header>
    <!-- Positioned, so what is absolutely placed inside (screen-reader-only inputs) scrolls with
         the body instead of hanging below the panel and stretching the page. -->
    <div class="relative min-h-0 flex-1 overflow-y-auto p-4" {@attach adopt}></div>
  </aside>
{/if}

<ConfirmDialog
  bind:open={() => host.asking, (open) => (open ? undefined : host.keep())}
  title={m.shell_panel_discard_title()}
  target={host.current?.title ?? ""}
  consequence={m.shell_panel_discard_consequence()}
  confirmLabel={m.shell_panel_discard_confirm()}
  onConfirm={async () => host.discard()}
/>
