<script lang="ts">
  import * as Sheet from "./index.ts";
  import type { Side } from "./sheet-content.svelte";

  let { side = "right" }: { side?: Side } = $props();
</script>

<Sheet.Root>
  <Sheet.Trigger>Open details</Sheet.Trigger>
  <Sheet.Content {side}>
    <Sheet.Header>
      <Sheet.Title>Connection details</Sheet.Title>
      <Sheet.Description>Host, port and database.</Sheet.Description>
    </Sheet.Header>
  </Sheet.Content>
</Sheet.Root>
