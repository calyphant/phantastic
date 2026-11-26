<script lang="ts">
  import TriangleAlertIcon from "@lucide/svelte/icons/triangle-alert";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { m } from "#paraglide/messages.js";

  // An enum (task 36): a select of the type's values from the enums list. A value the list does
  // not hold (the enum changed underneath) is shown and flagged, never dropped, and the structure
  // is read again once.

  let {
    value = $bindable(""),
    values,
    id,
    label,
    describedby,
    invalid = false,
    disabled = false,
    compact = false,
    onstale,
  }: {
    value?: string;
    /** The type's values, or `null` when the list could not be read. */
    values: readonly string[] | null;
    id: string;
    label: string;
    describedby?: string;
    invalid?: boolean;
    disabled?: boolean;
    /** Sized to sit in a grid cell. */
    compact?: boolean;
    onstale?: () => void;
  } = $props();

  const unknown = $derived(values !== null && value !== "" && !values.includes(value));
  const choices = $derived(values ?? (value ? [value] : []));

  let reported = false;
  $effect(() => {
    if (unknown && !reported) {
      reported = true;
      onstale?.();
    }
  });
</script>

<div class="flex flex-col gap-1">
  <Select.Root type="single" bind:value {disabled}>
    <Select.Trigger
      {id}
      class={compact
        ? "h-7 w-full rounded-none border-0 bg-transparent px-0 font-mono text-[13px] shadow-none focus-visible:ring-0 dark:bg-transparent"
        : "w-full max-w-72 font-mono"}
      aria-label={label}
      aria-describedby={describedby}
      aria-invalid={invalid || unknown ? "true" : undefined}
    >
      {value || m.field_enum_placeholder()}
    </Select.Trigger>
    <Select.Content>
      {#if unknown}
        <Select.Item {value} label={value} disabled>{value}</Select.Item>
      {/if}
      {#each choices as choice (choice)}
        <Select.Item value={choice} label={choice} class="font-mono">{choice}</Select.Item>
      {/each}
    </Select.Content>
  </Select.Root>
  {#if unknown}
    <p class="flex items-center gap-1 text-xs text-warning" data-testid="enum-unknown">
      <TriangleAlertIcon class="size-3.5" aria-hidden="true" />{m.field_enum_unknown({ value })}
    </p>
  {/if}
</div>
