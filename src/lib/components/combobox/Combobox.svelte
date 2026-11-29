<script lang="ts" module>
  export interface ComboboxItem {
    value: string;
    label: string;
    /** Shown but not choosable, with `hint` saying why. */
    disabled?: boolean;
    /** A second line under the label, such as the reason an item cannot be chosen. */
    hint?: string;
  }
</script>

<script lang="ts">
  import CheckIcon from "@lucide/svelte/icons/check";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import { buttonVariants } from "#lib/components/ui/button/index.ts";
  import * as Command from "#lib/components/ui/command/index.ts";
  import * as Popover from "#lib/components/ui/popover/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";

  let {
    items,
    value = $bindable(),
    placeholder,
    label,
    onSearch,
    onValueChange,
    id,
    disabled = false,
    class: className,
  }: {
    items: ComboboxItem[];
    value?: string;
    /** Shown on the trigger while nothing is chosen. */
    placeholder: string;
    /** The accessible name of the trigger; the search box inside is "Search {label}". */
    label: string;
    /**
     * For a list the server filters: called with the typed text, and the items shown are taken
     * as already filtered. Without it the list filters the given items itself.
     */
    onSearch?: (query: string) => void;
    /** Called with the chosen value, after `value` is set. */
    onValueChange?: (value: string) => void;
    id?: string;
    disabled?: boolean;
    class?: string;
  } = $props();

  let open = $state(false);
  const selected = $derived(items.find((item) => item.value === value));

  function choose(next: string) {
    value = next;
    // bits-ui returns focus to the trigger when the popover closes.
    open = false;
    onValueChange?.(next);
  }
</script>

<Popover.Root bind:open>
  <Popover.Trigger {id} {disabled}>
    {#snippet child({ props })}
      <!-- The popover trigger already carries aria-expanded and aria-controls. -->
      <button
        {...props}
        type="button"
        role="combobox"
        aria-label={label}
        class={cn(
          buttonVariants({ variant: "outline" }),
          "w-full justify-between font-normal",
          !selected && "text-muted-foreground",
          className
        )}
      >
        <span class="truncate">{selected?.label ?? placeholder}</span>
        <ChevronsUpDownIcon class="opacity-50" aria-hidden="true" />
      </button>
    {/snippet}
  </Popover.Trigger>
  <Popover.Content class="w-(--bits-popover-anchor-width) min-w-48 p-0" align="start">
    <!-- Named apart from the trigger, so the two comboboxes are not announced alike. -->
    <Command.Root label={m.combobox_search_label({ label })} shouldFilter={!onSearch}>
      <Command.Input
        placeholder={m.combobox_search()}
        oninput={(event) => onSearch?.(event.currentTarget.value)}
      />
      <Command.List>
        <Command.Empty>{m.combobox_empty()}</Command.Empty>
        <Command.Group>
          {#each items as item (item.value)}
            <!-- `value` is the id, so two items with the same label stay distinct; the label is
                 what the filter matches through `keywords`. -->
            <Command.Item
              value={item.value}
              keywords={[item.label]}
              disabled={item.disabled}
              onSelect={() => choose(item.value)}
            >
              <CheckIcon
                aria-hidden="true"
                class={cn(item.value !== value && "text-transparent")}
              />
              {#if item.hint}
                <span class="flex min-w-0 flex-col">
                  <span class="truncate">{item.label}</span>
                  <span class="text-xs text-text-secondary">{item.hint}</span>
                </span>
              {:else}
                {item.label}
              {/if}
            </Command.Item>
          {/each}
        </Command.Group>
      </Command.List>
    </Command.Root>
  </Popover.Content>
</Popover.Root>
