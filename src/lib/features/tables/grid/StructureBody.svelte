<script lang="ts">
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import TablePropertiesIcon from "@lucide/svelte/icons/table-properties";
  import { tick, type ComponentProps } from "svelte";
  import ConfirmDialog from "#lib/components/confirm/ConfirmDialog.svelte";
  import { Button, buttonVariants } from "#lib/components/ui/button/index.ts";
  import TableStructure from "#lib/features/schema/table/TableStructure.svelte";
  import { setPanelHost, type PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import { m } from "#paraglide/messages.js";

  // The Structure panel's body (Phase 5 task 35). The shell has one panel, and this is it, so the
  // tabs' editors cannot open a panel of their own beside it: this body gives them a host of its
  // own, and an open editor takes the body's place with a way back. The tabs stay mounted
  // underneath, hidden, so the open tab and its scroll survive the editor.

  let {
    host,
    schemaHref,
    structure,
  }: {
    /** The nested host the tabs' editors open in. */
    host: PanelHost;
    schemaHref: string;
    structure: ComponentProps<typeof TableStructure>;
  } = $props();

  // The host is made once with the panel and never swapped, so reading it once is the point.
  // svelte-ignore state_referenced_locally
  setPanelHost(host);

  let back = $state<HTMLElement | null>(null);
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
    // The way back takes focus first: it says where the person is, and Tab goes on to the editor.
    if (id !== null) void tick().then(() => back?.focus());
    else if (wasOpen) {
      // The tabs were hidden; what opened the editor can take focus again once they show.
      const back = opener;
      opener = null;
      void tick().then(() => back?.focus());
    }
  });
</script>

{#if host.current}
  <!-- The editor names itself in its own heading; this row only leads back to the tabs. -->
  <div data-testid="structure-editor">
    <div class="mb-3 border-b pb-2">
      <Button
        variant="ghost"
        size="sm"
        bind:ref={back}
        onclick={() => host.close()}
        data-testid="structure-back"
      >
        <ArrowLeftIcon aria-hidden="true" />{m.structure_panel_back()}
      </Button>
    </div>
    {@render host.current.content()}
  </div>
{/if}

<div hidden={host.current !== null} data-testid="structure-tabs">
  <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
    <p class="min-w-0 flex-1 text-sm text-text-secondary">{m.structure_panel_lead()}</p>
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
    <a
      href={schemaHref}
      class={buttonVariants({ variant: "outline", size: "sm" })}
      data-testid="structure-open-in-schema"
    >
      <TablePropertiesIcon aria-hidden="true" />{m.structure_panel_open_in_schema()}
    </a>
  </div>
  <TableStructure {...structure} />
</div>

<ConfirmDialog
  bind:open={() => host.asking, (open) => (open ? undefined : host.keep())}
  title={m.shell_panel_discard_title()}
  target={host.current?.title ?? ""}
  consequence={m.shell_panel_discard_consequence()}
  confirmLabel={m.shell_panel_discard_confirm()}
  onConfirm={async () => host.discard()}
/>
