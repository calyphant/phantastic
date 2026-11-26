<script lang="ts">
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import { m } from "#paraglide/messages.js";

  // `boolean` (task 30): a switch. NULL is the field's own "Set NULL" control, so the switch only
  // ever holds true or false and a third state is never guessed from a missing value.

  let {
    value = $bindable(false),
    id,
    label,
    describedby,
    disabled = false,
  }: {
    value?: boolean;
    id: string;
    label: string;
    describedby?: string;
    disabled?: boolean;
  } = $props();
</script>

<div class="flex items-center gap-2">
  <Switch {id} bind:checked={value} aria-label={label} aria-describedby={describedby} {disabled} />
  <span class="font-mono text-xs text-text-secondary" aria-hidden="true"
    >{value ? m.field_true() : m.field_false()}</span
  >
</div>
