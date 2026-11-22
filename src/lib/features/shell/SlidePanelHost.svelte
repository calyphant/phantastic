<script lang="ts">
  import XIcon from "@lucide/svelte/icons/x";
  import { tick } from "svelte";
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

{#snippet body()}
  {#if host.current}
    {@render host.current.content()}
  {/if}
{/snippet}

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
        <div class="px-4 pb-4">{@render body()}</div>
      {/if}
    </Sheet.Content>
  </Sheet.Root>
{:else if host.current}
  <aside
    aria-labelledby="slide-panel-title"
    data-slot="slide-panel"
    class="sticky top-0 flex h-svh w-96 shrink-0 flex-col border-l bg-surface"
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
    <div class="min-h-0 flex-1 overflow-y-auto p-4">{@render body()}</div>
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
