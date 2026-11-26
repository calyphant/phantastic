<script lang="ts">
  import type { ConnectionResponse } from "#lib/api/index.ts";
  import { connectionAccess, readOnlyMessage } from "#lib/domain/access/can.ts";
  import { m } from "#paraglide/messages.js";
  import { useBanners } from "./banners.svelte.ts";

  // What the connection itself says about writing (F1, F2), from `capabilities.access`. Read-only
  // is a standing fact the person may dismiss once read. Unverified access passes on its own (the
  // scan re-checks it), so it is dismissible too, but it is not called read-only. A required
  // baseline blocks schema and migration writes until it is taken, so it stays.

  let { connection }: { connection: ConnectionResponse } = $props();

  const banners = useBanners();
  const access = $derived(connectionAccess(connection));

  $effect(() => {
    if (access.write !== "no") return;
    return banners?.register({
      id: `read-only:${connection.id}`,
      kind: "read_only_connection",
      tone: "info",
      title: m.banner_read_only_title(),
      description: readOnlyMessage(access.reason),
      dismissible: true,
    });
  });

  $effect(() => {
    if (access.write !== "unknown") return;
    return banners?.register({
      id: `access-unverified:${connection.id}`,
      kind: "access_unverified",
      tone: "info",
      title: m.banner_access_unverified_title(),
      description: m.access_unverified_message(),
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
