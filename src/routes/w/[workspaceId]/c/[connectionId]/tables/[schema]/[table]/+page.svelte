<script lang="ts">
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can } from "#lib/domain/access/can.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import GuestPrintGuard from "#lib/features/tables/GuestPrintGuard.svelte";
  import TableEditor from "#lib/features/tables/TableEditor.svelte";
  import { createGridState } from "#lib/features/tables/grid/grid-state.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // One table's rows (Phase 4 task 24). The document title leads with the table's name through
  // `titleLead`, which the workspace layout reads.

  let { data }: PageProps = $props();

  const live = useConnection(() => ({
    workspaceId: data.workspaceId,
    connection: data.connection,
    loadedAt: data.connectionLoadedAt,
  }));

  const grid = createGridState(() => ({
    workspaceId: data.workspaceId,
    connection: live.current,
    role: data.role,
    guest: data.access === "guest",
    impersonating: data.impersonating,
    userId: data.user?.id ?? null,
    schema: data.schema,
    table: data.table,
    seeds: {
      pk: data.pk,
      detail: data.detail,
      display: data.display,
      sensitive: data.sensitive,
      enums: data.enums,
      firstPage: data.firstPage,
      loadedAt: data.loadedAt,
    },
  }));

  const canPing = $derived(
    can("connections.ping", { role: data.role, guest: data.access === "guest" }).allowed
  );
  const listHref = $derived(
    `${pathOf("/w/[workspaceId]/c/[connectionId]/tables", {
      workspaceId: data.workspaceId,
      connectionId: data.connection.id,
    })}?schema=${encodeURIComponent(data.schema)}`
  );
</script>

<PageHeader title={data.table} lead={data.schema} compact>
  {#snippet actions()}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
    <a
      href={listHref}
      class="inline-flex items-center gap-1 text-sm text-text-secondary hover:text-text-primary"
    >
      <ArrowLeftIcon class="size-4" aria-hidden="true" />{m.tables_title()}
    </a>
  {/snippet}
</PageHeader>

<GuestPrintGuard guest={data.access === "guest"}>
  {#key `${data.connection.id}:${data.schema}.${data.table}`}
    <TableEditor {grid} workspaceId={data.workspaceId} {canPing} />
  {/key}
</GuestPrintGuard>
