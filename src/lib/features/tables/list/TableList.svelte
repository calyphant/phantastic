<script lang="ts">
  import ClockIcon from "@lucide/svelte/icons/clock";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import GlobeIcon from "@lucide/svelte/icons/globe";
  import TableIcon from "@lucide/svelte/icons/table";
  import { createQuery } from "@tanstack/svelte-query";
  import type { Component } from "svelte";
  import {
    browserClient,
    listTables,
    workspace,
    type DataTableItem,
    type DataTableListResponse,
  } from "#lib/api/index.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import DataTable from "#lib/components/data-table/DataTable.svelte";
  import type { Column } from "#lib/components/data-table/types.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { isIdentifier } from "#lib/domain/tables/identifier.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { pathOf } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { tablesKeys } from "../keys.ts";

  // The tables of one schema (Phase 4 task 19, D1, D3). The list is a query seeded from the
  // page's `load`, so a `schema_changed` frame refetches it. A name the table routes refuse is
  // listed, so the person sees it, without a link, and says why.

  let {
    workspaceId,
    connectionId,
    schema,
    seed,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    seed: { data: DataTableListResponse; loadedAt: number } | null;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const query = createQuery(() => ({
    queryKey: tablesKeys.list(scope, connectionId, schema),
    queryFn: ({ signal }) => listTables(browserClient(scope), connectionId, schema, signal),
    ...(seed ? seedFromLoad(seed.data, seed.loadedAt) : {}),
  }));

  let filter = $state("");
  const count = $derived(new Intl.NumberFormat(getLocale()));

  const TYPES = {
    "BASE TABLE": { icon: TableIcon, label: m.tables_type_table },
    VIEW: { icon: EyeIcon, label: m.tables_type_view },
    FOREIGN: { icon: GlobeIcon, label: m.tables_type_foreign },
    "LOCAL TEMPORARY": { icon: ClockIcon, label: m.tables_type_temporary },
  } satisfies Record<DataTableItem["table_type"], { icon: Component; label: () => string }>;

  const hrefOf = (table: string) =>
    pathOf("/w/[workspaceId]/c/[connectionId]/tables/[schema]/[table]", {
      workspaceId,
      connectionId,
      schema,
      table,
    });

  const columns: Column<DataTableItem>[] = [
    { id: "name", header: m.tables_col_name(), cell: nameCell, width: 260, frozen: true },
    { id: "type", header: m.tables_col_type(), cell: typeCell, width: 140 },
    { id: "size", header: m.tables_col_size(), cell: sizeCell, width: 120, align: "end" },
    { id: "rows", header: m.tables_col_rows(), cell: rowsCell, width: 140, align: "end" },
    {
      id: "columns",
      header: m.tables_col_columns(),
      value: (row) => count.format(row.column_count),
      width: 100,
      align: "end",
    },
  ];

  const visible = (data: DataTableListResponse) => {
    const needle = filter.trim().toLowerCase();
    return needle
      ? data.tables.filter((t) => t.table_name.toLowerCase().includes(needle))
      : data.tables;
  };
</script>

{#snippet nameCell(row: DataTableItem)}
  {#if isIdentifier(row.table_name)}
    <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
    <a
      href={hrefOf(row.table_name)}
      class="truncate font-medium text-primary underline-offset-2 hover:underline"
      data-testid="table-link">{row.table_name}</a
    >
  {:else}
    <span
      class="flex min-w-0 flex-col leading-tight"
      aria-disabled="true"
      data-testid="table-refused"
    >
      <span class="truncate text-text-secondary">{row.table_name}</span>
      <span class="truncate text-[11px] text-text-muted">{m.tables_name_refused()}</span>
    </span>
  {/if}
{/snippet}

{#snippet typeCell(row: DataTableItem)}
  {@const type = TYPES[row.table_type]}
  <Badge variant="outline" class="gap-1">
    <type.icon class="size-3" aria-hidden="true" />{type.label()}
  </Badge>
{/snippet}

{#snippet sizeCell(row: DataTableItem)}
  {#if row.size}{row.size}{:else}<Unknown reason={m.tables_size_unknown()} />{/if}
{/snippet}

{#snippet rowsCell(row: DataTableItem)}
  <!-- Postgres reports -1 for a table never analysed: that is not a count (C43). -->
  {#if typeof row.row_estimate === "number" && row.row_estimate >= 0}
    {m.tables_rows_about({ count: count.format(row.row_estimate) })}
  {:else}
    <Unknown reason={m.tables_estimate_unknown()} />
  {/if}
{/snippet}

<AsyncView {query} isEmpty={(data) => data.tables.length === 0}>
  {#snippet empty()}
    <EmptyState
      icon={TableIcon}
      title={m.tables_empty_title({ schema })}
      description={m.tables_empty_description()}
    />
  {/snippet}
  {#snippet success(data)}
    <DataTable
      rows={visible(data)}
      {columns}
      rowKey={(row) => row.table_name}
      label={m.tables_list_label({ schema })}
      {filter}
      onFilterChange={(next) => (filter = next)}
      height="min(36rem, 70vh)"
      gridLines="rows"
      statusBar
    />
  {/snippet}
</AsyncView>
