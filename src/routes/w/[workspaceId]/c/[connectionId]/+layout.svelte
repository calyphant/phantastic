<script lang="ts">
  import { createHeartbeat } from "#lib/features/connections/heartbeat.svelte.ts";
  import type { LayoutProps } from "./$types";

  // Every page of a connection keeps its database awake while the tab is open (task 8). Keyed on
  // both ids: moving to another connection tears the old heartbeat down before the new one starts.

  let { params, children }: LayoutProps = $props();

  $effect(() => {
    const heartbeat = createHeartbeat({
      workspaceId: params.workspaceId,
      connectionId: params.connectionId,
    });
    return heartbeat.start();
  });
</script>

{@render children()}
