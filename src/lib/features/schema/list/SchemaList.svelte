<script lang="ts">
  import ClockIcon from "@lucide/svelte/icons/clock";
  import DatabaseIcon from "@lucide/svelte/icons/database";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import LayersIcon from "@lucide/svelte/icons/layers";
  import TableIcon from "@lucide/svelte/icons/table";
  import { createQuery } from "@tanstack/svelte-query";
  import type { Component } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import {
    browserClient,
    getProjectedSchema,
    listSchemaTables,
    workspace,
    type TableListResponse,
  } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import AsyncView from "#lib/components/async-view/AsyncView.svelte";
  import DataTable from "#lib/components/data-table/DataTable.svelte";
  import type { Column } from "#lib/components/data-table/types.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import * as Tooltip from "#lib/components/ui/tooltip/index.ts";
  import * as Select from "#lib/components/ui/select/index.ts";
  import { Switch } from "#lib/components/ui/switch/index.ts";
  import * as ToggleGroup from "#lib/components/ui/toggle-group/index.ts";
  import { seedFromLoad } from "#lib/features/query/seed.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { schemaKeys } from "../keys.ts";
  import AccessMatrix from "../access/AccessMatrix.svelte";
  import PendingBanner from "../PendingBanner.svelte";
  import {
    filterRows,
    KIND_FILTERS,
    liveRows,
    partitionCount,
    projectedRows,
    type KindFilter,
    type SchemaRow,
  } from "./rows.ts";

  // One schema's tables, views and materialized views (Phase 5 tasks 20 and 23). The list makes no
  // per-table call (D3). Partitions are hidden behind "Show partitions" so a table with hundreds of
  // them stays readable. `?view=projected` reads the schema with its pending migrations applied,
  // only while it is on (D5); a table the server says a migration changes is marked from the
  // server's `sources`, never from a diff of our own.

  const TABLE_PAGE: RouteId = "/w/[workspaceId]/c/[connectionId]/schema/[schema]/tables/[table]";

  let {
    workspaceId,
    connectionId,
    schema,
    seed,
    pages,
  }: {
    workspaceId: string;
    connectionId: string;
    schema: string;
    seed: { data: TableListResponse; loadedAt: number } | null;
    /** The pages of this build; a spec passes its own set. */
    pages?: ReadonlySet<RouteId>;
  } = $props();

  const scope = $derived(workspace(workspaceId));
  const list = createQuery(() => ({
    queryKey: schemaKeys.tables(scope, connectionId, schema),
    queryFn: ({ signal }) => listSchemaTables(browserClient(scope), connectionId, schema, signal),
    ...(seed ? seedFromLoad(seed.data, seed.loadedAt) : {}),
  }));

  const view = $derived(page.url.searchParams.get("view"));
  const projectedOn = $derived(view === "projected");
  const accessOn = $derived(view === "access");
  const diagramOn = $derived(view === "diagram");
  // The branch the switcher picked (`?series=`, Phase 6 task 62, D26): the projected read is
  // that branch's projection, and the key carries it so switching branches refetches.
  const seriesId = $derived(page.url.searchParams.get("series"));
  const projected = createQuery(() => ({
    queryKey: schemaKeys.projected(scope, connectionId, schema, seriesId),
    queryFn: ({ signal }) =>
      getProjectedSchema(browserClient(scope), connectionId, schema, seriesId, signal),
    enabled: projectedOn,
  }));

  const pending = $derived((list.data?.projection_banner?.pending_count ?? 0) > 0);

  let nameFilter = $state("");
  let kind = $state<KindFilter>("all");
  let showPartitions = $state(false);

  const numbers = $derived(new Intl.NumberFormat(getLocale()));
  const linked = $derived(pageExists(TABLE_PAGE, pages));
  const hrefOf = (table: string) =>
    pathOf(TABLE_PAGE, { workspaceId, connectionId, schema, table });

  const KINDS = {
    table: { icon: TableIcon, label: m.schemas_kind_table },
    view: { icon: EyeIcon, label: m.schemas_kind_view },
    materialized_view: { icon: DatabaseIcon, label: m.schemas_kind_materialized_view },
  } satisfies Record<SchemaRow["kind"], { icon: Component; label: () => string }>;

  const KIND_LABELS: Record<KindFilter, () => string> = {
    all: m.schemas_kind_all,
    table: m.schemas_kind_tables,
    view: m.schemas_kind_views,
    materialized_view: m.schemas_kind_materialized_views,
    partitioned: m.schemas_kind_partitioned,
  };

  const columns: Column<SchemaRow>[] = [
    { id: "name", header: m.schemas_col_name(), cell: nameCell, width: 300, frozen: true },
    { id: "kind", header: m.schemas_col_kind(), cell: kindCell, width: 400 },
    { id: "rows", header: m.schemas_col_rows(), cell: rowsCell, width: 140, align: "end" },
    { id: "comment", header: m.schemas_col_comment(), cell: commentCell, width: 300 },
  ];

  const current = $derived(
    projectedOn ? "projected" : accessOn ? "access" : diagramOn ? "diagram" : "live"
  );

  function setView(next: string) {
    if (!next || next === current) return;
    const url = new URL(page.url.href);
    if (next === "live") url.searchParams.delete("view");
    else url.searchParams.set("view", next);
    // eslint-disable-next-line svelte/no-navigation-without-resolve -- the current page, query only
    void goto(`${url.pathname}${url.search}`, { replace: true, reset: false });
  }
</script>

{#snippet nameCell(row: SchemaRow)}
  <span class="flex min-w-0 flex-col leading-tight">
    {#if linked}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
      <a
        href={hrefOf(row.name)}
        class="truncate font-medium text-primary underline-offset-2 hover:underline"
        data-testid="schema-table-link">{row.name}</a
      >
    {:else}
      <span class="truncate font-medium" data-testid="schema-table-name">{row.name}</span>
    {/if}
    {#if row.partitionOf !== null}
      {#if linked}
        <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
        <a
          href={hrefOf(row.partitionOf)}
          class="truncate text-[11px] text-text-secondary underline-offset-2 hover:underline"
          data-testid="partition-of">{m.schemas_partition_of({ name: row.partitionOf })}</a
        >
      {:else}
        <span class="truncate text-[11px] text-text-secondary" data-testid="partition-of"
          >{m.schemas_partition_of({ name: row.partitionOf })}</span
        >
      {/if}
    {/if}
  </span>
{/snippet}

{#snippet kindCell(row: SchemaRow)}
  {@const entry = KINDS[row.kind]}
  <span class="flex min-w-0 flex-nowrap items-center gap-1 overflow-hidden">
    <Badge variant="outline" class="gap-1">
      <entry.icon class="size-3" aria-hidden="true" />{entry.label()}
    </Badge>
    {#if row.isPartitioned}
      <Badge variant="secondary" class="gap-1" data-testid="partitioned">
        <LayersIcon class="size-3" aria-hidden="true" />{m.schemas_kind_partitioned()}
      </Badge>
    {/if}
    {#if row.changedBy.length > 0}
      <Tooltip.Hint text={row.changedBy.join(", ")}>
        <Badge variant="outline" class={TONE_CLASS.warning} data-testid="changed-by-pending">
          <ClockIcon class="size-3" aria-hidden="true" />
          <span>{m.schemas_changed_by_pending()}</span>
        </Badge>
      </Tooltip.Hint>
    {/if}
  </span>
{/snippet}

{#snippet rowsCell(row: SchemaRow)}
  {#if row.estimate === null}
    <Unknown reason={m.schemas_estimate_unknown()} />
  {:else}
    {m.schemas_rows_about({ count: numbers.format(row.estimate) })}
  {/if}
{/snippet}

{#snippet commentCell(row: SchemaRow)}
  <span class="truncate text-text-secondary">{row.comment ?? ""}</span>
{/snippet}

{#snippet viewToggle()}
  <div class="ml-auto flex flex-col gap-1">
    <span id="schema-view-label" class="text-sm font-medium">{m.schemas_view_label()}</span>
    <ToggleGroup.Root
      type="single"
      value={current}
      onValueChange={setView}
      aria-labelledby="schema-view-label"
      variant="outline"
    >
      <ToggleGroup.Item value="live">{m.schemas_view_live()}</ToggleGroup.Item>
      <ToggleGroup.Item
        value="projected"
        disabled={!pending && !projectedOn}
        title={pending ? undefined : m.schemas_view_nothing_pending()}
        data-testid="view-projected">{m.schemas_view_projected()}</ToggleGroup.Item
      >
      <ToggleGroup.Item value="access" data-testid="view-access"
        >{m.schemas_view_access()}</ToggleGroup.Item
      >
      <ToggleGroup.Item value="diagram" data-testid="view-diagram"
        >{m.schemas_view_diagram()}</ToggleGroup.Item
      >
    </ToggleGroup.Root>
    {#if !pending}
      <span class="text-xs text-text-secondary">{m.schemas_view_nothing_pending()}</span>
    {/if}
  </div>
{/snippet}

{#snippet toolbar(rows: SchemaRow[])}
  {@const hidden = partitionCount(rows)}
  <div class="mb-3 flex flex-wrap items-end gap-4">
    <div class="flex flex-col gap-1">
      <Label for="schema-kind">{m.schemas_kind_filter_label()}</Label>
      <Select.Root
        type="single"
        value={kind}
        onValueChange={(next) => (kind = (next as KindFilter) || "all")}
      >
        <Select.Trigger id="schema-kind" class="w-48" data-testid="schema-kind">
          {KIND_LABELS[kind]()}
        </Select.Trigger>
        <Select.Content>
          {#each KIND_FILTERS as option (option)}
            <Select.Item value={option} label={KIND_LABELS[option]()} />
          {/each}
        </Select.Content>
      </Select.Root>
    </div>
    {#if hidden > 0}
      <div class="flex items-center gap-2 pb-2">
        <Switch id="schema-partitions" bind:checked={showPartitions} />
        <Label for="schema-partitions">{m.schemas_show_partitions()}</Label>
        {#if !showPartitions}
          <span class="text-xs text-text-secondary" data-testid="partitions-hidden"
            >{m.schemas_partitions_hidden({ count: hidden })}</span
          >
        {/if}
      </div>
    {/if}
    {@render viewToggle()}
  </div>
{/snippet}

{#snippet table(rows: SchemaRow[])}
  {@render toolbar(rows)}
  {@const visible = filterRows(rows, { name: nameFilter, kind, showPartitions })}
  {#if visible.length === 0 && (kind !== "all" || nameFilter.trim())}
    <p class="py-6 text-sm text-text-secondary" data-testid="schema-filtered-empty">
      {m.schemas_filtered_empty()}
    </p>
  {/if}
  <DataTable
    rows={visible}
    {columns}
    rowKey={(row) => row.name}
    label={m.schemas_list_label({ schema })}
    filter={nameFilter}
    onFilterChange={(next) => (nameFilter = next)}
    height="min(36rem, 70vh)"
    gridLines="rows"
    statusBar
  />
{/snippet}

<AsyncView query={list} isEmpty={(data) => data.tables.length === 0}>
  {#snippet empty()}
    <EmptyState
      icon={TableIcon}
      title={m.schemas_empty_title({ schema })}
      description={m.schemas_empty_description()}
    />
  {/snippet}
  {#snippet success(data)}
    <PendingBanner banner={data.projection_banner} {workspaceId} {connectionId} {pages} />
    {#if accessOn}
      <div class="mb-3 flex">{@render viewToggle()}</div>
      <AccessMatrix {workspaceId} {connectionId} {schema} />
    {:else if diagramOn}
      <div class="mb-3 flex">{@render viewToggle()}</div>
      <!-- Imported on demand, so the list's bundle carries neither the flow nor ELK (D6). -->
      {#await import("../diagram/SchemaDiagram.svelte")}
        <p class="text-sm text-text-secondary" role="status">{m.diagram_loading()}</p>
      {:then { default: SchemaDiagram }}
        <SchemaDiagram
          {workspaceId}
          {connectionId}
          {schema}
          order={data.tables.map((t) => t.name)}
          hrefOf={linked ? hrefOf : null}
        />
      {:catch}
        <p role="alert" class="text-sm text-destructive">{m.diagram_load_failed()}</p>
      {/await}
    {:else if projectedOn}
      <AsyncView query={projected}>
        {#snippet success(next)}
          {@const rows = projectedRows(next, data.tables)}
          {#if rows === null}
            <p class="mb-3 text-sm text-text-secondary" data-testid="projected-nothing">
              {m.schemas_projected_nothing({ schema })}
            </p>
            {@render table(liveRows(data.tables))}
          {:else}
            {@render table(rows)}
          {/if}
        {/snippet}
      </AsyncView>
    {:else}
      {@render table(liveRows(data.tables))}
    {/if}
  {/snippet}
</AsyncView>
