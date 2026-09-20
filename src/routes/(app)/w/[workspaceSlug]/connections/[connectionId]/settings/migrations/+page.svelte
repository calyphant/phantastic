<script lang="ts">
  import { page } from "$app/stores";
  import type { ConnectionResponse } from "$lib/api/types";
  import MigrationGovernanceEditor from "$lib/components/migrations/MigrationGovernanceEditor.svelte";

  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);
  // svelte-ignore state_referenced_locally
  const initialEnvId = $page.url.searchParams.get("environment_id");
  const readOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
</script>

<svelte:head>
  <title>Migration governance — {conn?.name ?? "Connection"}</title>
</svelte:head>

{#key connId}
  <MigrationGovernanceEditor
    connectionId={connId}
    connectionName={conn?.name ?? ""}
    initialEnvironmentId={initialEnvId}
    {readOnly}
    {timelineHref}
    syncEnvironmentToUrl={true}
  />
{/key}
