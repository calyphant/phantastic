<script lang="ts">
  import { invalidateAll } from "$app/navigation";
  import { toApiError } from "#lib/api/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import { can } from "#lib/domain/access/can.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import SchemaList from "#lib/features/schema/list/SchemaList.svelte";
  import AsleepBanner from "#lib/features/tables/AsleepBanner.svelte";
  import GuestPrintGuard from "#lib/features/tables/GuestPrintGuard.svelte";
  import type { PageProps } from "./$types";

  // One schema's list (Phase 5 task 20). The view is in `?view=` (D5).

  let { data }: PageProps = $props();

  const asleep = $derived(
    (!data.schemas.ok && data.schemas.status === 503) ||
      (!data.tables.ok && data.tables.status === 503)
  );
  const canPing = $derived(
    can("connections.ping", { role: data.role, guest: data.access === "guest" }).allowed
  );
  const failure = $derived(
    !asleep && !data.schemas.ok
      ? presentError(
          toApiError(null, new Response(null, { status: data.schemas.status })),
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
{:else}
  <GuestPrintGuard guest={data.access === "guest"}>
    {#key `${data.connection.id}:${data.schema}`}
      <SchemaList
        workspaceId={data.workspaceId}
        connectionId={data.connection.id}
        schema={data.schema}
        seed={data.tables.ok ? { data: data.tables.data, loadedAt: data.tablesLoadedAt } : null}
      />
    {/key}
  </GuestPrintGuard>
{/if}
