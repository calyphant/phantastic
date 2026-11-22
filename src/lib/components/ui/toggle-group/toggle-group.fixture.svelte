<script lang="ts">
  import * as ToggleGroup from "./index.ts";

  let { value = $bindable("table") }: { value?: string } = $props();
</script>

<ToggleGroup.Root type="single" bind:value aria-label="View">
  <ToggleGroup.Item value="table">Table</ToggleGroup.Item>
  <ToggleGroup.Item value="diagram">Diagram</ToggleGroup.Item>
  <ToggleGroup.Item value="sql">SQL</ToggleGroup.Item>
</ToggleGroup.Root>
