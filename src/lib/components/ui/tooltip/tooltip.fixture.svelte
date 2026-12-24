<script lang="ts">
  import * as Tooltip from "./index.ts";
</script>

<Tooltip.Provider delayDuration={0}>
  <Tooltip.Root>
    <Tooltip.Trigger>Copy</Tooltip.Trigger>
    <Tooltip.Content>Copy the connection string</Tooltip.Content>
  </Tooltip.Root>

  <Tooltip.Hint text="Read-only connection">
    <button type="button" disabled>Drop table</button>
  </Tooltip.Hint>

  <Tooltip.Hint text={undefined}>
    <button type="button">Enabled action</button>
  </Tooltip.Hint>
</Tooltip.Provider>
