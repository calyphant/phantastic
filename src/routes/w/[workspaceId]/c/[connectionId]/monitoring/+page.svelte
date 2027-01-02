<script lang="ts">
  import MonitoringView from "#lib/features/monitoring/MonitoringView.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.monitoring_title()}</title></svelte:head>

<MonitoringView
  workspaceId={data.workspaceId}
  connection={data.connection}
  role={data.role}
  guest={data.access === "guest"}
  impersonating={data.impersonating}
  initialOverview={data.overview.ok ? data.overview.data : null}
  initialHealth={data.health.ok ? data.health.data : null}
  initialHistory={data.history.ok ? data.history.data : null}
  loadedAt={data.loadedAt}
/>
