<script lang="ts">
  import CircleAlertIcon from "@lucide/svelte/icons/circle-alert";
  import CopyIcon from "@lucide/svelte/icons/copy";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import FilterIcon from "@lucide/svelte/icons/filter";
  import GitPullRequestArrowIcon from "@lucide/svelte/icons/git-pull-request-arrow";
  import LockIcon from "@lucide/svelte/icons/lock";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import RefreshCwIcon from "@lucide/svelte/icons/refresh-cw";
  import TableIcon from "@lucide/svelte/icons/table";
  import type { Snippet } from "svelte";
  import { isApiError, type ColumnInfo, type PendingSchemaChange } from "#lib/api/index.ts";
  import DataTable from "#lib/components/data-table/DataTable.svelte";
  import type { ActiveCell, Column, MenuTarget, Sort } from "#lib/components/data-table/types.ts";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.ts";
  import EmptyState from "#lib/components/states/EmptyState.svelte";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { rowIdentity } from "#lib/domain/tables/address.ts";
  import { filterForCell, sortable } from "#lib/domain/tables/grid.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { pageExists, pathOf, type RouteId } from "#lib/features/shell/routes.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import AsleepBanner from "../AsleepBanner.svelte";
  import { cellText, computedCell, formatCell } from "../cell-format.ts";
  import { blockerMessage } from "../messages.ts";
  import type { WindowRow } from "../rows-window.svelte.ts";
  import Cell from "./Cell.svelte";
  import ColumnActions from "./ColumnActions.svelte";
  import ColumnMenu from "./ColumnMenu.svelte";
  import ColumnMenuItems from "./ColumnMenuItems.svelte";
  import FilterBar from "./FilterBar.svelte";
  import type { GridState } from "./grid-state.svelte.ts";
  import type { ColumnStructure } from "./structure.ts";

  // The table's grid (Phase 4 task 24): the window of rows, the filters and sort, why it cannot
  // write, and the table's state banners (spreadsheet.md, "Grid states").

  let {
    grid,
    workspaceId,
    canPing,
    toolbar,
    cellOverlay,
    rowMarker,
    onCellActivate,
    editingText,
    table = $bindable(),
    height,
    selected,
    onSelectionChange,
    cellMenu,
    structure,
  }: {
    grid: GridState;
    workspaceId: string;
    canPing: boolean;
    /** Controls beside Refresh (new row, export), from the page. */
    toolbar?: Snippet;
    /** What a cell shows instead of its value (an inline editor, a presence mark), by row. */
    cellOverlay?: Snippet<[WindowRow, ColumnInfo]>;
    /** Presence, an unsaved mark or an action, in the row-number gutter. */
    rowMarker?: Snippet<[WindowRow]>;
    /** Enter or a double click on a cell, to edit it. */
    onCellActivate?: (entry: WindowRow, column: string) => void;
    /** What is being typed into a cell edited in place, for the formula bar to follow. */
    editingText?: (entry: WindowRow, column: string) => string | null;
    /** The data table, to put focus back on its active cell after an edit in a cell. */
    table?: {
      focusActive: (move?: "stay" | "down" | "right") => Promise<void>;
      copy: () => Promise<boolean>;
    };
    /** A fixed scroll height; by default the grid fills the window below where it starts. */
    height?: string;
    /** The chosen rows, by `rowIdentity`; the selection column shows when a handler is given. */
    selected?: ReadonlySet<string>;
    onSelectionChange?: (keys: Set<string>) => void;
    /** The editor's items in a cell's right-click menu (edit, NULL, delete), for its row. */
    cellMenu?: Snippet<[WindowRow, ColumnInfo | null]>;
    /** The column menu's schema items, from the page that holds the Structure panel. */
    structure?: ColumnStructure;
  } = $props();

  let filterBar = $state<{ startOn: (name: string) => void }>();
  let columnActions = $state<{
    setDisplay: (column: ColumnInfo) => Promise<void>;
    mask: (column: ColumnInfo) => void;
    unmask: (column: ColumnInfo) => void;
  }>();
  const menuProps = {
    get structure() {
      return structure;
    },
    onfilter: (name: string) => filterBar?.startOn(name),
    ondisplay: (column: ColumnInfo) => void columnActions?.setDisplay(column),
    onmask: (column: ColumnInfo) => columnActions?.mask(column),
    onunmask: (column: ColumnInfo) => columnActions?.unmask(column),
  };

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
  // Each pending change links to its migration once that page exists (Phase 6 D32).
  const MIGRATION: RouteId = "/w/[workspaceId]/c/[connectionId]/migrations/[migrationId]";
  const migrationPage = pageExists(MIGRATION);
  const highRisk = (change: PendingSchemaChange) =>
    change.conflict_severity === "hard_block" ||
    change.risk_level === "destructive" ||
    change.status === "failed";

  const displayOf = (column: ColumnInfo, entry: WindowRow) =>
    formatCell(column, entry.row[column.name], {
      sensitive: grid.sensitive.includes(column.name),
      locale,
      zone: undefined,
    });

  const columns = $derived<Column<WindowRow>[]>(
    grid.visibleColumns.map((column) => {
      const masked = grid.sensitive.includes(column.name);
      return {
        id: column.name,
        header: column.name,
        type: column.data_type,
        // What a copy takes and the status bar sums: the whole value as text.
        value: (entry: WindowRow) => cellText(displayOf(column, entry)),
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

  // Like a sheet, the grid runs to the bottom of the window: its height is what is left below
  // where it starts on the page. Banners above it can come and go, so the body is watched too.
  const BOTTOM_GAP = 24;
  const MIN_HEIGHT = 360;
  let root = $state<HTMLDivElement>();
  let fitted = $state<string>(`${MIN_HEIGHT}px`);
  $effect(() => {
    if (height || !root) return;
    const element = root;
    const fit = () => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      fitted = `${Math.max(MIN_HEIGHT, Math.floor(window.innerHeight - top - BOTTOM_GAP))}px`;
    };
    fit();
    // Fitting changes the body's height, which the observer is watching: done in the next frame,
    // not inside the observer's own callback, so the browser never reports a resize loop.
    let frame = 0;
    const later = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    const observer = new ResizeObserver(later);
    observer.observe(document.body);
    window.addEventListener("resize", later);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", later);
    };
  });

  const sort = $derived<Sort | null>(grid.sort);
  const keyOf = (entry: WindowRow) =>
    grid.pkColumns.length > 0
      ? rowIdentity(entry.lockKey, grid.pkColumns, entry.row)
      : `index:${entry.index}`;
</script>

{#snippet headerMenu(column: Column<WindowRow>)}
  {@const info = infoOf.get(column.id)}
  {#if info}<ColumnMenu {grid} column={info} {...menuProps} />{/if}
{/snippet}

<!-- The right-click menu (and Shift+F10, the Menu key): on a cell, what can be done with its
     value, its row and its column; on a header, the column's items; on a row number, the row's. -->
{#snippet contextMenu(target: MenuTarget<WindowRow>)}
  {@const info = target.column ? infoOf.get(target.column.id) : undefined}
  {@const entry = target.row}
  {#if target.rowIndex === 0 && info}
    <ColumnMenuItems kind="context" {grid} column={info} {...menuProps} />
  {:else if entry}
    {@const masked = info ? grid.sensitive.includes(info.name) : false}
    {@const filter = info ? filterForCell(info, entry.row[info.name], masked) : null}
    {#if grid.canCopy && target.block}
      <ContextMenu.Item onSelect={() => void table?.copy()} data-testid="cell-menu-copy">
        <CopyIcon aria-hidden="true" />
        {target.block.rows * target.block.cols > 1
          ? m.cell_menu_copy_block({ cells: String(target.block.rows * target.block.cols) })
          : m.cell_menu_copy()}
        <ContextMenu.Shortcut>Ctrl+C</ContextMenu.Shortcut>
      </ContextMenu.Item>
    {/if}
    {@render cellMenu?.(entry, info ?? null)}
    {#if filter}
      <ContextMenu.Item onSelect={() => (grid.filters = [...grid.filters, filter])}>
        <FilterIcon aria-hidden="true" />{m.cell_menu_filter_value()}
      </ContextMenu.Item>
    {/if}
    {#if info}
      <ContextMenu.Separator />
      <ContextMenu.Sub>
        <ContextMenu.SubTrigger>{m.cell_menu_column()}</ContextMenu.SubTrigger>
        <ContextMenu.SubContent class="w-56">
          <ColumnMenuItems kind="context" {grid} column={info} {...menuProps} />
        </ContextMenu.SubContent>
      </ContextMenu.Sub>
    {/if}
  {/if}
{/snippet}

{#snippet gridCell(entry: WindowRow, column: Column<WindowRow>)}
  {@const info = infoOf.get(column.id)}
  {#if info && cellOverlay}
    {@render cellOverlay(entry, info)}
  {:else if info}
    <Cell display={displayOf(info, entry)} computed={computedCell(info)} />
  {/if}
{/snippet}

<!-- The formula bar: which cell is active and its whole value, which the cell may cut. -->
{#snippet formulaBar(active: ActiveCell<WindowRow>)}
  {@const info = active.column ? infoOf.get(active.column.id) : undefined}
  {@const display = info && active.row ? displayOf(info, active.row) : null}
  {@const typing = info && active.row ? (editingText?.(active.row, info.name) ?? null) : null}
  <!-- Its geometry is inline, like the grid's, so the bar never changes height under the
       pointer when the name box fills, with the stylesheet loaded or not. -->
  <div
    class="items-stretch text-[13px]"
    style:display="flex"
    style:height="32px"
    style:overflow="hidden"
    data-testid="formula-bar"
  >
    <div
      class="flex w-28 shrink-0 items-center truncate border-r bg-surface-subtle px-2 font-mono text-xs text-text-secondary sm:w-44"
      data-testid="name-box"
    >
      {#if info && active.rowIndex > 0}
        {m.grid_name_box({ column: info.name, row: active.rowIndex })}
      {:else if info}
        {info.name}
      {/if}
    </div>
    <div
      aria-hidden="true"
      class="flex w-9 shrink-0 items-center justify-center border-r font-serif text-text-muted italic"
    >
      fx
    </div>
    <output
      class="flex min-w-0 flex-1 items-center px-2"
      aria-label={m.grid_formula_label()}
      data-testid="formula-value"
    >
      {#if typing !== null}
        <span class="truncate" data-testid="formula-typing">{typing}</span>
      {:else if display?.kind === "text"}
        <span
          class={["truncate", display.mono && "font-mono text-[12px]"]}
          title={cellText(display)}>{cellText(display)}</span
        >
      {:else if display}
        <Cell {display} />
      {/if}
    </output>
    {#if display && onCellActivate && !grid.blocker}
      <button
        type="button"
        class="flex w-9 shrink-0 items-center justify-center border-l text-text-muted hover:bg-muted hover:text-brand"
        aria-label={m.grid_formula_edit()}
        onclick={() => active.activate()}
        data-testid="formula-edit"><PencilIcon class="size-3.5" aria-hidden="true" /></button
      >
    {/if}
  </div>
{/snippet}

<div
  bind:this={root}
  class="flex min-h-0 flex-col gap-2"
  style:height={height ? undefined : fitted}
  data-testid="grid"
>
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
              {#if migrationPage}
                <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
                <a
                  class="underline-offset-2 hover:underline"
                  href={pathOf(MIGRATION, {
                    workspaceId,
                    connectionId: grid.ref.connectionId,
                    migrationId: change.migration_id,
                  })}
                  >{m.grid_pending_item({
                    label: change.label,
                    status: PENDING_STATUS[change.status](),
                  })}</a
                >
              {:else}
                {m.grid_pending_item({
                  label: change.label,
                  status: PENDING_STATUS[change.status](),
                })}
              {/if}
            </li>
          {/each}
        </ul>
      </Alert.Description>
    </Alert.Root>
  {/if}

  <!-- While the structure is still loading the skeleton below says so; once a read failed, the
       line says why editing waits. -->
  {#if grid.blocker && !(grid.blocker.reason === "structure_unknown" && grid.structureLoading)}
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
      bind:this={filterBar}
      columns={grid.columns}
      sensitive={grid.sensitive}
      filters={grid.filters}
      onchange={(next) => (grid.filters = next)}
    />
    <div class="flex flex-wrap items-center gap-2">
      {#if grid.hidden.length > 0}
        <Button
          variant="outline"
          size="sm"
          onclick={() => (grid.hidden = [])}
          data-testid="show-all-columns"
        >
          <EyeIcon aria-hidden="true" />{m.column_show_all({ count: String(grid.hidden.length) })}
        </Button>
      {/if}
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
  {:else}
    <!-- With no rows the header stays, so the columns, their menus and the filters that emptied
         the result are still in view; the message takes the body's place. -->
    {#snippet noRows()}
      {#if !grid.untouched}
        <EmptyState
          bordered={false}
          title={m.grid_no_match_title()}
          description={m.grid_no_match_description()}
        >
          {#snippet action()}
            <Button variant="outline" size="sm" onclick={() => (grid.filters = [])}>
              {m.grid_filter_clear()}
            </Button>
          {/snippet}
        </EmptyState>
      {:else}
        <EmptyState bordered={false} icon={TableIcon} title={m.grid_empty_title()} />
      {/if}
    {/snippet}
    <DataTable
      empty={noRows}
      rows={[]}
      totalCount={rows.total ?? 0}
      rowAt={(index) => rows.rowAt(index)}
      onRangeChange={(start, end) => rows.want(start, end)}
      {columns}
      cell={gridCell}
      {rowMarker}
      {onCellActivate}
      activeBar={formulaBar}
      {selected}
      {onSelectionChange}
      {contextMenu}
      {headerMenu}
      copyable={grid.canCopy}
      bind:this={table}
      rowKey={keyOf}
      label={m.grid_label({ table: `${grid.ref.schema}.${grid.ref.table}` })}
      {sort}
      onSortChange={(next) => (grid.sort = next)}
      rowNumbers
      statusBar
      height={height ?? "24rem"}
      fill={!height}
    />
  {/if}
</div>

<ColumnActions bind:this={columnActions} {grid} {workspaceId} />
