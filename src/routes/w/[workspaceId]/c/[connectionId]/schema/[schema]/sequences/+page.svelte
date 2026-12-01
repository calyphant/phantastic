<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { can } from "#lib/domain/access/can.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import SequenceList from "#lib/features/schema/sequences/SequenceList.svelte";
  import AsleepBanner from "#lib/features/tables/AsleepBanner.svelte";
  import type { PageProps } from "./$types";

  // One schema's sequences (Phase 5 tasks 69 to 71).

  let { data }: PageProps = $props();
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));
  const asleep = $derived(!data.sequences.ok && data.sequences.status === 503);
  const canPing = $derived(
    can("connections.ping", { role: data.role, guest: data.access === "guest" }).allowed
  );
</script>

{#if asleep}
  <AsleepBanner
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    {canPing}
    onwoke={() => void invalidateAll()}
  />
{:else}
  {#key `${data.connection.id}:${data.schema}`}
    <SequenceList
      workspaceId={data.workspaceId}
      connection={live.current}
      role={data.role}
      guest={data.access === "guest"}
      impersonating={data.impersonating}
      schema={data.schema}
      seed={data.sequences.ok ? { data: data.sequences.data, loadedAt: data.loadedAt } : null}
    />
  {/key}
{/if}
