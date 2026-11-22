<script lang="ts">
  import * as Command from "./index.ts";

  let { onSelect }: { onSelect: (value: string) => void } = $props();
  const tables = ["accounts", "invoices", "invoice_lines", "users"];
</script>

<Command.Root label="Tables">
  <!-- bits-ui names the input with the root's `label` through aria-labelledby. -->
  <Command.Input placeholder="Find a table" />
  <Command.List>
    <Command.Empty>No table matches.</Command.Empty>
    <Command.Group heading="Tables">
      {#each tables as table (table)}
        <Command.Item value={table} onSelect={() => onSelect(table)}>{table}</Command.Item>
      {/each}
    </Command.Group>
  </Command.List>
</Command.Root>
