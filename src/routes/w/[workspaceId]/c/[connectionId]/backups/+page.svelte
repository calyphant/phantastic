<script lang="ts">
  import BackupsView from "#lib/features/backups/BackupsView.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  let { data }: PageProps = $props();
</script>

<svelte:head><title>{m.backup_title()}</title></svelte:head>

<BackupsView
  workspaceId={data.workspaceId}
  connectionId={data.connection.id}
  connectionName={data.connection.name}
  role={data.role}
  guest={data.access === "guest"}
  impersonating={data.impersonating}
  tier={data.tier}
  initialBackups={data.backups.ok ? data.backups.data : null}
  initialSessions={data.sessions.ok ? data.sessions.data : null}
  initialSchedule={data.schedule.ok ? data.schedule.data : null}
  storageConfig={data.storage.ok ? data.storage.data : null}
  loadedAt={data.loadedAt}
/>
