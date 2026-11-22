<script lang="ts">
  import * as Tooltip from "./index.ts";
</script>

<Tooltip.Provider delayDuration={0}>
  <Tooltip.Root>
    <Tooltip.Trigger>Copy</Tooltip.Trigger>
    <Tooltip.Content>Copy the connection string</Tooltip.Content>
  </Tooltip.Root>
</Tooltip.Provider>
