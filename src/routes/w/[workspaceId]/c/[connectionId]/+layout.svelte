<script lang="ts">
  import { createHeartbeat } from "#lib/features/connections/heartbeat.svelte.ts";
  import type { LayoutProps } from "./$types";

  // Every page of a connection keeps its database awake while the tab is open (task 8). Keyed on
  // both ids: moving to another connection tears the old heartbeat down before the new one starts.

  let { params, children }: LayoutProps = $props();

  // `params` is a new object on every navigation, even between this connection's own pages; the
  // strings change only when the connection does, so the heartbeat is not restarted (and does not
  // beat again) on a move from the overview to settings.
  const workspaceId = $derived(params.workspaceId);
  const connectionId = $derived(params.connectionId);

  $effect(() => {
    const heartbeat = createHeartbeat({ workspaceId, connectionId });
    return heartbeat.start();
  });
</script>

{@render children()}
