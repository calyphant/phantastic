<script lang="ts">
  import type { WorkspaceSocket } from "#lib/features/realtime/socket.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import { useBanners } from "./banners.svelte.ts";

  // Live updates are paused. The socket raises `reconnectingLong` only after five seconds of
  // trying (F5), so a blip on a flaky network does not flash a banner.

  let { socket }: { socket: WorkspaceSocket } = $props();

  const banners = useBanners();

  $effect(() => {
    if (!socket.reconnectingLong) return;
    return banners?.register({
      id: "socket",
      kind: "socket_reconnecting",
      tone: "info",
      title: m.banner_reconnecting_title(),
      description: m.banner_reconnecting_body(),
      dismissible: false,
    });
  });
</script>
