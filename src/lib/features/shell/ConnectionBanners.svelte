<script lang="ts">
  import type { ConnectionResponse } from "#lib/api/index.ts";
  import { connectionAccess } from "#lib/domain/access/can.ts";
  import { m } from "#paraglide/messages.js";
  import { useBanners } from "./banners.svelte.ts";

  // What the connection itself says about writing (F1, F2). Read-only is a standing fact the
  // person may dismiss once read; a required baseline blocks schema and migration writes until it
  // is taken, so it stays.

  let { connection }: { connection: ConnectionResponse } = $props();

  const banners = useBanners();
  const access = $derived(connectionAccess(connection));

  $effect(() => {
    if (!access.readOnly) return;
    return banners?.register({
      id: `read-only:${connection.id}`,
      kind: "read_only_connection",
      tone: "info",
      title: m.banner_read_only_title(),
      description: m.access_read_only_connection_message(),
      dismissible: true,
    });
  });

  $effect(() => {
    if (access.lifecycle !== "baseline_required") return;
    return banners?.register({
      id: `baseline:${connection.id}`,
      kind: "baseline_required",
      tone: "warning",
      title: m.banner_baseline_title(),
      description: m.access_baseline_required_message(),
      dismissible: false,
    });
  });
</script>
