<script lang="ts">
  import ArrowLeftIcon from "@lucide/svelte/icons/arrow-left";
  import BotIcon from "@lucide/svelte/icons/bot";
  import TablePropertiesIcon from "@lucide/svelte/icons/table-properties";
  import UploadIcon from "@lucide/svelte/icons/upload";
  import { untrack } from "svelte";
  import { Button } from "#lib/components/ui/button/index.ts";
  import PageHeader from "#lib/components/page/PageHeader.svelte";
  import { can, connectionAccess } from "#lib/domain/access/can.ts";
  import { useAiState } from "#lib/features/ai/state.svelte.ts";
  import { useConnection } from "#lib/features/connections/overview/queries.svelte.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import GuestPrintGuard from "#lib/features/tables/GuestPrintGuard.svelte";
  import TableEditor from "#lib/features/tables/TableEditor.svelte";
  import StructurePanel from "#lib/features/tables/grid/StructurePanel.svelte";
  import type { ColumnStructure } from "#lib/features/tables/grid/structure.ts";
  import { createGridState } from "#lib/features/tables/grid/grid-state.svelte.ts";
  import { m } from "#paraglide/messages.js";
  import type { PageProps } from "./$types";

  // One table's rows (Phase 4 task 24), with its Structure panel beside the grid (Phase 5 task
  // 35). The document title leads with the table's name through `titleLead`, which the workspace
  // layout reads.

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

  // The panel reads the detail and masked columns under the grid's own keys (task 35), so the
  // seeds are the same load data and opening it fetches nothing new while that data is fresh.
  const settledSeed = <T,>(settled: { ok: true; data: T } | { ok: false }) =>
    settled.ok ? { data: settled.data, loadedAt: data.loadedAt } : null;
  let structure = $state<StructurePanel | null>(null);
  // The column menu's Rename, Change type and Add index (task 45) show where the Columns tab shows
  // its editors: a table no extension owns, for a role that may change schemas, disabled with the
  // reason when the role or connection may not (D16).
  const columnStructure = $derived.by((): ColumnStructure | undefined => {
    const detail = grid.detail;
    if (!detail || detail.kind !== "table" || detail.owning_extension) return undefined;
    const access = can("schema.change", {
      role: data.role,
      guest: data.access === "guest",
      impersonating: data.impersonating,
      connection: connectionAccess(live.current),
    });
    if (!access.allowed && access.presentation !== "disabled") return undefined;
    return {
      blocked: access.allowed ? null : access.blocker.label,
      open: (column, action) => structure?.edit(column, action),
    };
  });

  const ai = useAiState();
  $effect(() => {
    if (!ai) return;
    const connectionId = data.connection.id;
    const schema = data.schema;
    const table = data.table;
    const ready = live.current.schema_cache_ready ?? false;
    untrack(() => {
      ai.setContext({
        connectionId,
        surface: "table",
        schemaCacheReady: ready,
        context: {
          table_profile: { schema, table },
        },
      });
    });
  });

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
    <TableEditor {grid} workspaceId={data.workspaceId} {canPing} structure={columnStructure}>
      {#snippet actions()}
        {#if canImport && grid.detail?.kind === "table"}
          <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- direct route path -->
          <Button
            size="sm"
            variant="outline"
            href={`/w/${data.workspaceId}/c/${data.connection.id}/tables/import?schema=${encodeURIComponent(data.schema)}&table=${encodeURIComponent(data.table)}`}
            data-testid="table-import-into-btn"
          >
            <UploadIcon aria-hidden="true" />{m.table_import_into_action()}
          </Button>
        {/if}
        {#if ai?.available}
          <Button
            size="sm"
            variant="outline"
            onclick={() => ai.requestOpen({ tab: "ask", task: "table_explain" })}
            data-testid="ai-explain-table"
          >
            <BotIcon aria-hidden="true" />{m.ai_explain_table()}
          </Button>
        {/if}
        <Button
          size="sm"
          variant="outline"
          aria-pressed={structure?.showing() ?? false}
          onclick={() => structure?.open()}
          data-testid="structure-open"
        >
          <TablePropertiesIcon aria-hidden="true" />{m.structure_panel_open()}
        </Button>
      {/snippet}
    </TableEditor>
    <StructurePanel
      bind:this={structure}
      structure={{
        workspaceId: data.workspaceId,
        connection: live.current,
        role: data.role,
        guest: data.access === "guest",
        impersonating: data.impersonating,
        schema: data.schema,
        table: data.table,
        seed: settledSeed(data.detail),
        sensitiveSeed: settledSeed(data.sensitive),
      }}
    />
  {/key}
</GuestPrintGuard>
