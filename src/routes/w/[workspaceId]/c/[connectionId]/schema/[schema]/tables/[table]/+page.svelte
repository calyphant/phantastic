<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { toApiError } from "#lib/api/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { can } from "#lib/domain/access/can.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import TableStructure from "#lib/features/schema/table/TableStructure.svelte";
  import AsleepBanner from "#lib/features/tables/AsleepBanner.svelte";
  import GuestPrintGuard from "#lib/features/tables/GuestPrintGuard.svelte";
  import type { PageProps } from "./$types";

  // One table's structure (Phase 5 tasks 27 to 31). The tab is in `?tab=`.

  let { data }: PageProps = $props();

  // The connection as it stands now, so a capabilities change reaches the editors' access (D12).
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));

  const asleep = $derived(!data.detail.ok && data.detail.status === 503);
  const canPing = $derived(
    can("connections.ping", { role: data.role, guest: data.access === "guest" }).allowed
  );
  const failure = $derived(
    !asleep && !data.detail.ok
      ? presentError(
          toApiError(null, new Response(null, { status: data.detail.status })),
          {},
          {
            operation: "read",
          }
        )
      : null
  );
</script>

{#if asleep}
  <AsleepBanner
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    {canPing}
    onwoke={() => void invalidateAll()}
  />
{:else if failure}
  <ErrorState error={failure} onRetry={() => void invalidateAll()} />
{:else if data.detail.ok}
  <GuestPrintGuard guest={data.access === "guest"}>
    {#key `${data.connection.id}:${data.schema}:${data.table}`}
      <TableStructure
        workspaceId={data.workspaceId}
        connection={live.current}
        role={data.role}
        guest={data.access === "guest"}
        impersonating={data.impersonating}
        schema={data.schema}
        table={data.table}
        seed={{ data: data.detail.data, loadedAt: data.loadedAt }}
        sensitiveSeed={data.sensitive.ok
          ? { data: data.sensitive.data, loadedAt: data.loadedAt }
          : null}
      />
    {/key}
  </GuestPrintGuard>
{/if}
