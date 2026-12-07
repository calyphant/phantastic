<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can } from "#lib/domain/access/can.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import ExtensionCatalogue from "#lib/features/extensions/ExtensionCatalogue.svelte";
  import AsleepBanner from "#lib/features/tables/AsleepBanner.svelte";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The connection's extensions (Phase 5 tasks 81 to 84).

  let { data }: PageProps = $props();
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));
  const asleep = $derived(!data.extensions.ok && data.extensions.status === 503);
  const canPing = $derived(
    can("connections.ping", { role: data.role, guest: data.access === "guest" }).allowed
  );
</script>

<PageHeader title={m.extensions_title()} lead={m.extensions_lead()} />

{#if asleep}
  <AsleepBanner
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    {canPing}
    onwoke={() => void invalidateAll()}
  />
{:else}
  <ExtensionCatalogue
    workspaceId={data.workspaceId}
    connection={live.current}
    role={data.role}
    guest={data.access === "guest"}
    impersonating={data.impersonating}
    schema={data.installSchema}
    seed={data.extensions.ok ? { data: data.extensions.data, loadedAt: data.loadedAt } : null}
  />
{/if}
