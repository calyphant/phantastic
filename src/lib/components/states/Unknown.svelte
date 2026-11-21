<script lang="ts">
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import { m } from "#paraglide/messages.js";

  let {
    reason = m.state_unknown_reason(),
  }: {
    /** Why the fact could not be read, such as a missing grant on the catalog. */
    reason?: string;
  } = $props();
</script>

<!-- A fact Calyphant could not read is "Unknown", never off or empty (C43). The trigger is a
     button so the reason is reachable from the keyboard as well as on hover. -->
<Tooltip.Provider delayDuration={200}>
  <Tooltip.Root>
    <Tooltip.Trigger
      data-slot="unknown"
      class="cursor-help text-muted-foreground italic underline decoration-dotted underline-offset-2"
    >
      {m.state_unknown()}
    </Tooltip.Trigger>
    <Tooltip.Content>{reason}</Tooltip.Content>
  </Tooltip.Root>
</Tooltip.Provider>
