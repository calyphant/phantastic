<script lang="ts">
  import DatabaseIcon from "@lucide/svelte/icons/database";
  import EllipsisIcon from "@lucide/svelte/icons/ellipsis";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import TableIcon from "@lucide/svelte/icons/table";
  import type { Component } from "svelte";
  import type { TableDetailResponse } from "#lib/api/index.ts";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { buttonVariants } from "#lib/components/ui/button/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import type { PanelHost } from "#lib/features/shell/panel.svelte.ts";
  import type { SchemaEditing } from "../editing.svelte.ts";
  import DropTablePanel from "../tables/DropTablePanel.svelte";
  import RenameTablePanel from "../tables/RenameTablePanel.svelte";
  import TableCommentPanel from "../tables/TableCommentPanel.svelte";
  import { isIdentifier } from "#lib/domain/tables/identifier.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";

  // The table page's header (Phase 5 task 30): name, kind, comment and estimate, and Browse data
  // where the table editor can open it (D2, D23). The edit menu joins it with the editors.

  let {
    workspaceId,
    connectionId,
    schema,
    detail,
    editing,
    host,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    detail: TableDetailResponse;
    editing?: SchemaEditing;
    host?: PanelHost;
  } = $props();

  // The header menu (task 68, D23): rename and drop are structural, so an extension's table keeps
  // only the comment (D8). Views and materialized views take none of the three routes.
  const access = $derived(editing?.access ?? null);
  const editable = $derived(
    detail.kind === "table" &&
      !!host &&
      !!access &&
      (access.allowed || access.presentation === "disabled")
  );
  const reason = $derived(access && !access.allowed ? access.blocker.label : undefined);
  type Editor = "rename" | "comment" | "drop";
  let open = $state<Editor | null>(null);
  function show(editor: Editor, title: string) {
    if (!host) return;
    open = editor;
    host.open({
      id: `table:${editor}:${detail.schema}.${detail.name}`,
      title,
      content: panel,
      // Swapped for another of these editors, the state already names it.
      onClose: () => {
        if (host?.current?.content !== panel) open = null;
      },
    });
  }

  const KINDS = {
    table: { icon: TableIcon, label: m.schemas_kind_table },
    view: { icon: EyeIcon, label: m.schemas_kind_view },
    materialized_view: { icon: DatabaseIcon, label: m.schemas_kind_materialized_view },
  } satisfies Record<TableDetailResponse["kind"], { icon: Component; label: () => string }>;
  const kind = $derived(KINDS[detail.kind]);

  const GRID: RouteId = "/w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]";
  const PARENT: RouteId = "/w/[workspaceId]/c/[connectionId]/schema/[schema]/tables/[table]";
  // The Tables list leaves materialized views out, so the grid does not open them.
  const browse = $derived(
    detail.kind !== "materialized_view" && pageExists(GRID)
      ? isIdentifier(schema) && isIdentifier(detail.name)
        ? { href: pathOf(GRID, { workspaceId, connectionId, schema, table: detail.name }) }
        : { refused: true as const }
      : null
  );
  const numbers = $derived(new Intl.NumberFormat(getLocale()));
</script>

{#snippet panel()}
  {#if editing && open}
    {#if open === "rename"}
      <RenameTablePanel {editing} table={detail.name} onclose={() => host?.close()} />
    {:else if open === "comment"}
      <TableCommentPanel {editing} table={detail.name} current={detail.comment ?? null} />
    {:else}
      <DropTablePanel {editing} table={detail.name} onclose={() => host?.close()} />
    {/if}
  {/if}
{/snippet}

<header class="mb-4 flex flex-wrap items-start gap-4" data-testid="table-header">
  <div class="min-w-0 flex-1">
    <h2 class="flex flex-wrap items-center gap-2 text-xl font-medium">
      <span class="truncate font-mono">{detail.name}</span>
      <Badge variant="outline" class="gap-1">
        <kind.icon class="size-3" aria-hidden="true" />{kind.label()}
      </Badge>
      {#if detail.is_partitioned}
        <Badge variant="secondary" class="gap-1">
          <LayersIcon class="size-3" aria-hidden="true" />{m.schemas_kind_partitioned()}
        </Badge>
      {/if}
    </h2>
    {#if detail.partition_of}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
      <a
        class="text-sm text-text-secondary underline-offset-2 hover:underline"
        href={pathOf(PARENT, {
          workspaceId,
          connectionId,
          schema: detail.partition_of.schema,
          table: detail.partition_of.name,
        })}>{m.schemas_partition_of({ name: detail.partition_of.name })}</a
      >
    {/if}
    <p class="mt-1 text-sm text-text-secondary" data-testid="table-comment">
      {detail.comment || m.table_page_comment_none()}
    </p>
    <p class="mt-1 text-sm text-text-secondary">
      {#if typeof detail.row_count_estimate === "number" && detail.row_count_estimate >= 0}
        {m.table_page_rows_about({ count: numbers.format(detail.row_count_estimate) })}
      {:else}
        <Unknown reason={m.schemas_estimate_unknown()} />
      {/if}
    </p>
  </div>
  {#if editable}
    <DropdownMenu.Root>
      <Tooltip.Hint text={reason}>
        <DropdownMenu.Trigger
          class={buttonVariants({ variant: "outline", size: "icon" })}
          aria-label={m.schema_edit_table_actions()}
          disabled={!access?.allowed}
          data-testid="table-actions"
        >
          <EllipsisIcon aria-hidden="true" />
        </DropdownMenu.Trigger>
      </Tooltip.Hint>
      <DropdownMenu.Content align="end">
        {#if !detail.owning_extension}
          <DropdownMenu.Item
            onSelect={() => show("rename", m.schema_edit_rename_table({ table: detail.name }))}
            >{m.schema_edit_rename()}</DropdownMenu.Item
          >
        {/if}
        <DropdownMenu.Item
          onSelect={() => show("comment", m.schema_edit_table_comment({ table: detail.name }))}
          >{m.schema_edit_comment()}</DropdownMenu.Item
        >
        {#if !detail.owning_extension}
          <DropdownMenu.Separator />
          <DropdownMenu.Item
            variant="destructive"
            onSelect={() => show("drop", m.schema_edit_drop_table({ table: detail.name }))}
            >{m.schema_edit_drop()}</DropdownMenu.Item
          >
        {/if}
      </DropdownMenu.Content>
    </DropdownMenu.Root>
  {/if}
  {#if browse && "href" in browse}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
    <a href={browse.href} class={buttonVariants({ variant: "outline" })} data-testid="browse-data"
      >{m.table_page_browse_data()}</a
    >
  {:else if browse}
    <span class="text-xs text-text-secondary" data-testid="browse-refused"
      >{m.table_page_browse_refused()}</span
    >
  {/if}
</header>
