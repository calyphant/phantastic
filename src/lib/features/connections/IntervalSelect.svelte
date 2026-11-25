<script lang="ts">
  import * as Select from "#lib/components/ui/select/index.ts";
  import { m } from "#paraglide/messages.js";

  // The keep-alive interval (D8): 1, 5, 15, 30 or 60 minutes, all inside the API's 60 to 3600
  // seconds, plus the stored value when it is none of those, so a setting is never shown as another.

  let {
    value = $bindable(300),
    id,
    disabled = false,
  }: { value: number; id: string; disabled?: boolean } = $props();

  const CHOICES = [60, 300, 900, 1800, 3600];
  const choices = $derived(
    CHOICES.includes(value) ? CHOICES : [...CHOICES, value].sort((a, b) => a - b)
  );
  const label = (seconds: number) =>
    seconds % 60 === 0
      ? m.conn_interval_minutes({ count: seconds / 60 })
      : m.conn_interval_seconds({ count: seconds });
</script>

<Select.Root
  type="single"
  bind:value={() => String(value), (next) => (value = Number(next))}
  {disabled}
>
  <Select.Trigger {id} class="w-full sm:w-48" data-testid="keep-alive-interval">
    {label(value)}
  </Select.Trigger>
  <Select.Content>
    {#each choices as seconds (seconds)}
      <Select.Item value={String(seconds)} label={label(seconds)}>{label(seconds)}</Select.Item>
    {/each}
  </Select.Content>
</Select.Root>
