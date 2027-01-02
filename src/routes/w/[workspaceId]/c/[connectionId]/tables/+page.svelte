<script lang="ts">
  import TableIcon from "@lucide/svelte/icons/table";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import { invalidateAll } from "$app/navigation";
  import { Button } from "#lib/components/ui/button/index.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import NewTableButton from "#lib/features/schema/create-table/NewTableButton.svelte";
  import SchemaSelect from "#lib/features/schema/SchemaSelect.svelte";
  import AsleepBanner from "#lib/features/tables/AsleepBanner.svelte";
  import GuestPrintGuard from "#lib/features/tables/GuestPrintGuard.svelte";
  import TableList from "#lib/features/tables/list/TableList.svelte";
  import { toApiError } from "#lib/api/index.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // The connection's Tables (Phase 4 tasks 18 and 19). The schema is in `?schema=` (D2).

  let { data }: PageProps = $props();
  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));

  const asleep = $derived(
    (!data.schemas.ok && data.schemas.status === 503) ||
      (!data.tables.ok && data.tables.status === 503)
  );
  const canPing = $derived(
    can("connections.ping", { role: data.role, guest: data.access === "guest" }).allowed
  );
  const canImport = $derived(
    can("import.run", {
      role: data.role,
      guest: data.access === "guest",
      impersonating: data.impersonating,
      connection: connectionAccess(live.current),
    }).allowed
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

<PageHeader title={m.tables_title()} lead={m.tables_lead()}>
  {#snippet actions()}
    {#if data.schemas.ok}
      <SchemaSelect schemas={data.schemas.data.schemas} value={data.schema} class="w-56" />
    {/if}
    {#if data.schema !== null && canImport}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- direct route path -->
      <Button
        variant="outline"
        href={`/w/${data.workspaceId}/c/${data.connection.id}/tables/import?schema=${encodeURIComponent(data.schema)}`}
        data-testid="tables-import-btn"
      >
        <UploadIcon class="size-4" aria-hidden="true" />
        {m.tables_import_action()}
      </Button>
    {/if}
    {#if data.schema !== null}
      <!-- Kept mounted while the list reloads, so an open New table panel keeps its draft. -->
      <NewTableButton
        workspaceId={data.workspaceId}
        connection={live.current}
        role={data.role}
        guest={data.access === "guest"}
        impersonating={data.impersonating}
        schema={data.schema}
      />
    {/if}
  {/snippet}
</PageHeader>

{#if asleep}
  <AsleepBanner
    workspaceId={data.workspaceId}
    connectionId={data.connection.id}
    {canPing}
    onwoke={() => void invalidateAll()}
  />
{:else if failure}
  <ErrorState error={failure} onRetry={() => void invalidateAll()} />
{:else if data.schema === null}
  <EmptyState
    icon={TableIcon}
    title={m.tables_no_schema_title()}
    description={m.tables_no_schema_description()}
  />
{:else}
  <GuestPrintGuard guest={data.access === "guest"}>
    {#key `${data.connection.id}:${data.schema}`}
      <TableList
        workspaceId={data.workspaceId}
        connectionId={data.connection.id}
        schema={data.schema}
        seed={data.tables.ok ? { data: data.tables.data, loadedAt: data.tablesLoadedAt } : null}
      />
    {/key}
  </GuestPrintGuard>
{/if}
