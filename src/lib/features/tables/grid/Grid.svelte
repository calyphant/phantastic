<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import GitPullRequestArrowIcon from "@lucide/svelte/icons/git-pull-request-arrow";
  import LockIcon from "@lucide/svelte/icons/lock";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import TableIcon from "@lucide/svelte/icons/table";
  import type { Snippet } from "svelte";
  import { isApiError, type ColumnInfo, type PendingSchemaChange } from "#lib/api/index.ts";
  import DataTable from "#lib/components/data-table/DataTable.svelte";
  import type { Column, Sort } from "#lib/components/data-table/types.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { rowIdentity } from "#lib/domain/tables/address.ts";
  import { sortable } from "#lib/domain/tables/grid.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import AsleepBanner from "../AsleepBanner.svelte";
  import { computedCell, formatCell } from "../cell-format.ts";
  import { blockerMessage } from "../messages.ts";
  import type { WindowRow } from "../rows-window.svelte.ts";
  import Cell from "./Cell.svelte";
  import FilterBar from "./FilterBar.svelte";
  import type { GridState } from "./grid-state.svelte.ts";

  // The table's grid (Phase 4 task 24): the window of rows, the filters and sort, why it cannot
  // write, and the table's state banners (spreadsheet.md, "Grid states").

  let {
    grid,
    workspaceId,
    canPing,
    toolbar,
    cellOverlay,
    height = "min(40rem, 65vh)",
  }: {
    grid: GridState;
    workspaceId: string;
    canPing: boolean;
    /** Controls beside Refresh (new row, export), from the page. */
    toolbar?: Snippet;
    /** What a cell shows instead of its value (an inline editor, a presence mark), by row. */
    cellOverlay?: Snippet<[WindowRow, ColumnInfo]>;
    /** The scroll area's height. */
    height?: string;
  } = $props();

  const locale = $derived(getLocale());
  const rows = $derived(grid.rows);
  const asleep = $derived(
    [grid.structureError, rows.error].some((e) => isApiError(e) && e.status === 503)
  );
  const failure = $derived(asleep ? null : (grid.structureError ?? rows.error));

  const PENDING_STATUS = {
    pending: m.grid_pending_status_pending,
    blocked_conflict: m.grid_pending_status_blocked_conflict,
    blocked_validation: m.grid_pending_status_blocked_validation,
    failed: m.grid_pending_status_failed,
  } satisfies Record<PendingSchemaChange["status"], () => string>;

  const pending = $derived(grid.pk?.pending_schema_changes ?? []);
  const highRisk = (change: PendingSchemaChange) =>
    change.conflict_severity === "hard_block" ||
    change.risk_level === "destructive" ||
    change.status === "failed";

  const columns = $derived<Column<WindowRow>[]>(
    grid.columns.map((column) => {
      const masked = grid.sensitive.includes(column.name);
      return {
        id: column.name,
        header: column.name,
        type: column.data_type,
        sortable: sortable(masked),
        width: 180,
        align: formatAlign(column),
        frozen: grid.pkColumns.includes(column.name) && grid.pkColumns.length <= 2,
      };
    })
  );

  function formatAlign(column: ColumnInfo): "start" | "end" {
    return /^(smallint|integer|bigint|numeric|real|double precision)/.test(
      column.base_type ?? column.data_type
    ) && !column.is_array
      ? "end"
      : "start";
  }

  const infoOf = $derived(new Map(grid.columns.map((column) => [column.name, column])));

  const sort = $derived<Sort | null>(grid.sort);
  const keyOf = (entry: WindowRow) =>
    grid.pkColumns.length > 0
      ? rowIdentity(entry.lockKey, grid.pkColumns, entry.row)
      : `index:${entry.index}`;
</script>

{#snippet gridCell(entry: WindowRow, column: Column<WindowRow>)}
  {@const info = infoOf.get(column.id)}
  {#if info && cellOverlay}
    {@render cellOverlay(entry, info)}
  {:else if info}
    <Cell
      display={formatCell(info, entry.row[info.name], {
        sensitive: grid.sensitive.includes(info.name),
        locale,
        zone: undefined,
      })}
      computed={computedCell(info)}
    />
  {/if}
{/snippet}

<div class="flex flex-col gap-3" data-testid="grid">
  {#if asleep}
    <AsleepBanner
      {workspaceId}
      connectionId={grid.ref.connectionId}
      {canPing}
      onwoke={() => void grid.invalidateStructure()}
    />
  {/if}

  {#if grid.structureChanged}
    <Alert.Root data-testid="structure-changed">
      <CircleAlertIcon aria-hidden="true" />
      <Alert.Title>{m.grid_structure_changed_title()}</Alert.Title>
      <Alert.Description>
        <p>{m.grid_structure_changed_description()}</p>
        <Button class="mt-2" size="sm" variant="outline" onclick={() => grid.reloadStructure()}>
          {m.grid_structure_reload()}
        </Button>
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if pending.length > 0}
    <Alert.Root data-testid="pending-changes">
      <GitPullRequestArrowIcon aria-hidden="true" />
      <Alert.Title>{m.grid_pending_title()}</Alert.Title>
      <Alert.Description>
        <ul class="list-disc pl-4">
          {#each pending as change (change.migration_id)}
            <li class={highRisk(change) ? "font-medium text-destructive" : undefined}>
              {m.grid_pending_item({
                label: change.label,
                status: PENDING_STATUS[change.status](),
              })}
            </li>
          {/each}
        </ul>
      </Alert.Description>
    </Alert.Root>
  {/if}

  {#if grid.blocker}
    <p
      class="flex items-center gap-2 rounded-md border bg-surface-subtle px-3 py-2 text-sm text-text-secondary"
      data-testid="grid-blocker"
    >
      <LockIcon class="size-4 shrink-0" aria-hidden="true" />
      <span
        ><span class="font-medium text-text-primary">{m.grid_read_only_title()}.</span>
        {blockerMessage(grid.blocker)}</span
      >
    </p>
  {/if}

  {#if grid.pk && grid.pkColumns.length === 0}
    <p class="text-xs text-text-secondary" data-testid="no-pk-paging">{m.grid_no_pk_paging()}</p>
  {/if}

  <div class="flex flex-wrap items-center justify-between gap-2">
    <FilterBar
      columns={grid.columns}
      sensitive={grid.sensitive}
      filters={grid.filters}
      onchange={(next) => (grid.filters = next)}
    />
    <div class="flex items-center gap-2">
      {@render toolbar?.()}
      <Button variant="outline" size="sm" onclick={() => rows.refresh()}>
        <RefreshCwIcon aria-hidden="true" />{m.grid_refresh()}
      </Button>
    </div>
  </div>

  {#if failure}
    <ErrorState
      error={presentError(failure, {}, { operation: "read" })}
      onRetry={() => void grid.invalidateStructure()}
    />
  {:else if asleep}
    <!-- The banner above says why and offers Wake up. -->
  {:else if grid.structureLoading || rows.loading}
    <div role="status" aria-busy="true" class="flex flex-col gap-2" data-testid="grid-loading">
      <span class="sr-only">{m.state_loading()}</span>
      <Skeleton class="h-8 w-full" />
      <Skeleton class="h-8 w-full" />
      <Skeleton class="h-8 w-5/6" />
    </div>
  {:else if rows.total === 0 && !grid.untouched}
    <EmptyState title={m.grid_no_match_title()} description={m.grid_no_match_description()}>
      {#snippet action()}
        <Button variant="outline" size="sm" onclick={() => (grid.filters = [])}>
          {m.grid_filter_clear()}
        </Button>
      {/snippet}
    </EmptyState>
  {:else if rows.total === 0}
    <EmptyState icon={TableIcon} title={m.grid_empty_title()} />
  {:else}
    <DataTable
      rows={[]}
      totalCount={rows.total ?? 0}
      rowAt={(index) => rows.rowAt(index)}
      onRangeChange={(start, end) => rows.want(start, end)}
      {columns}
      cell={gridCell}
      rowKey={keyOf}
      label={m.grid_label({ table: `${grid.ref.schema}.${grid.ref.table}` })}
      {sort}
      onSortChange={(next) => (grid.sort = next)}
      rowNumbers
      statusBar
      {height}
    />
  {/if}
</div>
