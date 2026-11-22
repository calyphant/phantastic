<script lang="ts" module>
  export interface SwitchItem {
    id: string;
    label: string;
    href: string;
  }
</script>

<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import { goto } from "$app/navigation";
  import { buttonVariants } from "#lib/components/ui/button/index.ts";
  import * as Command from "#lib/components/ui/command/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";

  // A header switcher (F1): the current workspace or connection on its trigger, and the others in
  // a searchable list that is read only once the list is opened.

  let {
    label,
    current,
    currentId,
    items,
    status,
    open = $bindable(false),
    onRetry,
    note,
  }: {
    /** What is being switched, for the trigger's accessible name ("Switch workspace"). */
    label: string;
    /** The name on the trigger. */
    current: string;
    currentId: string;
    items: SwitchItem[];
    status: "loading" | "error" | "ready";
    open?: boolean;
    onRetry: () => void;
    /** A line under the list, for example when only the first page is shown. */
    note?: string;
  } = $props();

  async function choose(item: SwitchItem) {
    open = false;
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- items carry pathOf hrefs
    if (item.id !== currentId) await goto(item.href);
  }
</script>

<Popover.Root bind:open>
  <Popover.Trigger>
    {#snippet child({ props })}
      <button
        {...props}
        type="button"
        aria-label={m.shell_switch({ what: label, current })}
        class={cn(buttonVariants({ variant: "ghost", size: "sm" }), "max-w-48 justify-between")}
      >
        <span class="truncate">{current}</span>
        <ChevronsUpDownIcon class="opacity-50" aria-hidden="true" />
      </button>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="w-72 p-0" align="start">
    <Command.Root label={m.combobox_search_label({ label })}>
      <Command.Input placeholder={m.combobox_search()} />
      <Command.List>
        {#if status === "loading"}
          <div class="grid gap-2 p-2" aria-busy="true" aria-label={m.state_loading()}>
            <Skeleton class="h-6" />
            <Skeleton class="h-6" />
            <Skeleton class="h-6" />
          </div>
        {:else if status === "error"}
          <div class="grid gap-2 p-3 text-sm" role="alert">
            <p>{m.shell_switch_failed()}</p>
            <button
              type="button"
              class={cn(buttonVariants({ variant: "outline", size: "sm" }), "justify-self-start")}
              onclick={onRetry}
            >
              {m.state_retry()}
            </button>
          </div>
        {:else}
          <Command.Empty>{m.combobox_empty()}</Command.Empty>
          <Command.Group>
            {#each items as item (item.id)}
              <Command.Item value={item.id} keywords={[item.label]} onSelect={() => choose(item)}>
                <CheckIcon
                  aria-hidden="true"
                  class={cn(item.id !== currentId && "text-transparent")}
                />
                <span class="truncate">{item.label}</span>
              </Command.Item>
            {/each}
          </Command.Group>
        {/if}
      </Command.List>
      {#if note && status === "ready"}
        <p class="border-t px-3 py-2 text-xs text-muted-foreground">{note}</p>
      {/if}
    </Command.Root>
  </Popover.Content>
</Popover.Root>
