<script lang="ts">
  import PowerOffIcon from "@lucide/svelte/icons/power-off";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import WakeButton from "#lib/features/connections/WakeButton.svelte";
  import { m } from "#paraglide/messages.js";

  // A `503` from a table read: the database is asleep or unreachable (D26). Wake up is Phase 3's
  // button; once a ping wakes it, the page reads again.

  let {
    workspaceId,
    connectionId,
    canPing,
    onwoke,
  }: {
    workspaceId: string;
    connectionId: string;
    canPing: boolean;
    onwoke: () => void;
  } = $props();
</script>

<Alert.Root data-testid="asleep-banner">
  <PowerOffIcon aria-hidden="true" />
  <Alert.Title>{m.tables_asleep_title()}</Alert.Title>
  <Alert.Description>
    <p>{m.tables_asleep_description()}</p>
    {#if canPing}
      <div class="mt-2">
        <WakeButton {workspaceId} {connectionId} onanswer={(woke) => woke && onwoke()} />
      </div>
    {/if}
  </Alert.Description>
</Alert.Root>
