<script lang="ts" generics="T">
  import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { Snippet } from "svelte";
  import { tick } from "svelte";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import { moveCell, uniqueByKey, type Cell } from "./grid.ts";
  import {
    columnWidth,
    gridTemplate,
    gutterWidths,
    minWidth,
    ROW_HEIGHT,
    stickyOffsets,
  } from "./layout.ts";
  import type { Column, Density, Sort } from "./types.ts";
  import { createRowVirtualizer } from "./virtual.svelte.ts";

  let {
    rows,
    columns,
    rowKey,
    label,
    totalCount,
    sort = null,
    onSortChange,
    filter,
    onFilterChange,
    selected,
    onSelectionChange,
    onEndReached,
    rowAt,
    onRangeChange,
    cell: cellOf,
    onColumnResize,
    density = "compact",
    gridLines = "both",
    rowNumbers = false,
    striped = false,
    statusBar = false,
    toolbar,
    height = "24rem",
  }: {
    /** The rows loaded so far, in the server's order. */
    rows: readonly T[];
    columns: readonly Column<T>[];
    /** A stable, unique key per row (an id, or stable fields plus the index for rows without). */
    rowKey: (row: T) => string;
    /** Names the grid, such as "Rows of public.users". */
    label: string;
    /** Rows the server has, for `aria-rowcount` and the status bar, when more than are loaded. */
    totalCount?: number;
    sort?: Sort | null;
    /** Sorting is done by the server: the table reports the ask and shows what comes back. */
    onSortChange?: (sort: Sort | null) => void;
    /** The filter text. A filter input shows when `onFilterChange` is given. */
    filter?: string;
    onFilterChange?: (filter: string) => void;
    /** Selected row keys. A selection column shows when `onSelectionChange` is given. */
    selected?: ReadonlySet<string>;
    onSelectionChange?: (selected: Set<string>) => void;
    /** The last loaded row came into view and the server has more: fetch the next page. */
    onEndReached?: () => void;
    /**
     * Window mode (D4): the row at an index of the whole result, or `undefined` while it is not
     * loaded, which draws a busy placeholder. `totalCount` then sizes the scroll area and `rows`
     * is ignored, so a table of any size holds only the rows the owner keeps.
     */
    rowAt?: (index: number) => T | undefined;
    /** Window mode: the indices drawn (overscan included), so the owner can load what they need. */
    onRangeChange?: (start: number, end: number) => void;
    /** One snippet for every column without its own `cell`, given the row and the column. */
    cell?: Snippet<[T, Column<T>]>;
    /** A column's new width, to keep it across visits. */
    onColumnResize?: (column: string, width: number) => void;
    density?: Density;
    /** `both` draws cell borders like a spreadsheet; `rows` only separates rows. */
    gridLines?: "both" | "rows";
    /** A frozen gutter with the row's position, like a spreadsheet. */
    rowNumbers?: boolean;
    striped?: boolean;
    /** A footer with the row count and the selection. */
    statusBar?: boolean;
    /** Controls placed beside the filter, such as an export button. */
    toolbar?: Snippet;
    height?: string;
  } = $props();

  const windowed = $derived(rowAt !== undefined);
  const list = $derived(windowed ? [] : uniqueByKey(rows, rowKey));
  const total = $derived(
    windowed ? Math.max(0, totalCount ?? 0) : Math.max(totalCount ?? list.length, list.length)
  );
  /** Rows the grid draws: every loaded row, or in window mode the whole result. */
  const count = $derived(windowed ? total : list.length);
  /** The row at an index, or `undefined` for a window row not loaded yet. */
  const rowOf = (index: number): T | undefined => (rowAt ? rowAt(index) : list[index]);
  /** Every key that is loaded: the list, or the drawn rows of the window. */
  const keyOf = (index: number): string => {
    const row = rowOf(index);
    return row === undefined ? `\u0000placeholder:${index}` : rowKey(row);
  };
  const selectable = $derived(onSelectionChange !== undefined);
  const chosen = $derived(selected ?? new Set<string>());
  const rowHeight = $derived(ROW_HEIGHT[density]);
  const headerHeight = $derived(
    columns.some((c) => c.type) ? rowHeight + 16 : Math.max(rowHeight, 32)
  );

  // Widths the person dragged to; everything else comes from the column definitions.
  let resized = $state<Record<string, number>>({});
  const widths = $derived(columns.map((column) => columnWidth(column, resized)));
  const gutters = $derived(gutterWidths(rowNumbers, selectable));
  const offset = $derived(gutters.length);
  const selectCol = $derived(selectable ? (rowNumbers ? 1 : 0) : -1);
  const colCount = $derived(columns.length + offset);
  const template = $derived(gridTemplate(gutters, widths));
  const sticky = $derived(stickyOffsets(gutters, columns, widths));
  const lastFrozen = $derived(sticky.findLastIndex((left) => left !== null));

  let scroller = $state<HTMLDivElement>();

  const virtualizer = createRowVirtualizer(() => ({
    count,
    scrollElement: scroller,
    rowHeight,
    overscan: 10,
  }));
  // The virtualizer learns a new count one effect later, so right after the rows shrink (a filter)
  // it can still hand back indices past the end; those are not drawn.
  const items = $derived(virtualizer.items.filter((item) => item.index < count));

  // Window mode reports what is drawn, so the owner loads those pages and no others.
  let reported = "";
  $effect(() => {
    if (!onRangeChange || items.length === 0) return;
    const start = items[0].index;
    const end = items[items.length - 1].index;
    const range = `${start}:${end}`;
    if (range === reported) return;
    reported = range;
    onRangeChange(start, end);
  });

  // Ask for the next page once, when the last loaded row is drawn and the server has more.
  let askedAt = -1;
  $effect(() => {
    const last = items.at(-1);
    if (!last || !onEndReached || windowed) return;
    if (last.index === list.length - 1 && list.length < total && askedAt !== list.length) {
      askedAt = list.length;
      onEndReached();
    }
  });

  // One cell holds the tab stop (roving tabindex): Tab enters and leaves the grid once.
  let active = $state<Cell>({ row: 0, col: 0 });
  const activeCell = $derived({
    row: Math.min(active.row, count),
    col: Math.min(active.col, Math.max(0, colCount - 1)),
  });

  async function focusCell(cell: Cell) {
    active = cell;
    if (cell.row > 0) virtualizer.scrollToIndex(cell.row - 1, { align: "auto" });
    // A row out of view is drawn only after the scroll settles, so wait for it, but not forever.
    for (let attempt = 0; attempt < 30; attempt += 1) {
      await tick();
      const target = scroller?.querySelector<HTMLElement>(`[data-cell="${cell.row}:${cell.col}"]`);
      if (target) {
        target.focus({ preventScroll: cell.row === 0 });
        // Sideways, a cell can hide under the frozen columns; bring it out.
        target.scrollIntoView({ block: "nearest", inline: "nearest" });
        return;
      }
      await new Promise((resolve) => requestAnimationFrame(resolve));
    }
  }

  function toggleSort(column: Column<T>) {
    if (!column.sortable || !onSortChange) return;
    // asc, then desc, then the server's own order.
    if (sort?.column !== column.id) onSortChange({ column: column.id, direction: "asc" });
    else if (sort.direction === "asc") onSortChange({ column: column.id, direction: "desc" });
    else onSortChange(null);
  }

  function toggleRow(key: string) {
    // A new set for the owner to keep; this component never holds selection of its own.
    const keys = [...chosen];
    onSelectionChange?.(new Set(chosen.has(key) ? keys.filter((k) => k !== key) : [...keys, key]));
  }

  const numbers = $derived(new Intl.NumberFormat(getLocale()));

  // In window mode only loaded rows can be chosen, so "all" means every row the window holds.
  const loadedKeys = $derived(
    windowed
      ? items.flatMap((item) => {
          const row = rowOf(item.index);
          return row === undefined ? [] : [rowKey(row)];
        })
      : list.map(rowKey)
  );
  const selectedCount = $derived(
    windowed ? chosen.size : list.filter((row) => chosen.has(rowKey(row))).length
  );
  const allSelected = $derived(loadedKeys.length > 0 && loadedKeys.every((key) => chosen.has(key)));
  const someSelected = $derived(selectedCount > 0 && !allSelected);

  function toggleAll() {
    onSelectionChange?.(allSelected ? new Set() : new Set([...chosen, ...loadedKeys]));
  }

  function resize(index: number, width: number) {
    const column = columns[index];
    const next = Math.max(minWidth(column), Math.round(width));
    resized = { ...resized, [column.id]: next };
    return next;
  }

  /** Space or Enter: sort from a header, select from the gutter. */
  function activate(cell: Cell) {
    const inGutter = cell.col < offset;
    if (cell.row === 0) {
      if (cell.col === selectCol) toggleAll();
      else if (!inGutter) toggleSort(columns[cell.col - offset]);
      return;
    }
    const row = rowOf(cell.row - 1);
    if (inGutter && selectable && row !== undefined) toggleRow(rowKey(row));
  }

  function onkeydown(event: KeyboardEvent) {
    if (!(event.target as HTMLElement).dataset.cell) return;
    const cell = activeCell;
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      activate(cell);
      return;
    }
    // Alt with the arrows widens or narrows the column under a header cell.
    if (event.altKey && cell.row === 0 && cell.col >= offset) {
      const step = event.key === "ArrowRight" ? 16 : event.key === "ArrowLeft" ? -16 : 0;
      if (step !== 0) {
        event.preventDefault();
        const index = cell.col - offset;
        const width = resize(index, widths[index] + step);
        onColumnResize?.(columns[index].id, width);
        return;
      }
    }
    const visible = scroller ? Math.floor((scroller.clientHeight - headerHeight) / rowHeight) : 1;
    const to = moveCell(
      event.key,
      cell,
      { rows: count, cols: colCount, page: visible },
      event.ctrlKey || event.metaKey
    );
    if (!to) return;
    event.preventDefault();
    void focusCell(to);
  }

  function startResize(event: PointerEvent, index: number) {
    event.preventDefault();
    event.stopPropagation();
    const handle = event.currentTarget as HTMLElement;
    handle.setPointerCapture(event.pointerId);
    const startX = event.clientX;
    const startWidth = widths[index];
    let width = startWidth;
    const move = (e: PointerEvent) => (width = resize(index, startWidth + e.clientX - startX));
    const end = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", end);
      handle.removeEventListener("pointercancel", end);
      if (width !== startWidth) onColumnResize?.(columns[index].id, width);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", end);
    handle.addEventListener("pointercancel", end);
  }

  const sortOf = (column: Column<T>) =>
    sort?.column === column.id ? (sort.direction === "asc" ? "ascending" : "descending") : "none";

  const isActive = (row: number, col: number) => activeCell.row === row && activeCell.col === col;

  /** Inline geometry for a track: sticky left for frozen ones, so they hold without the CSS. */
  const stickyStyle = (col: number) =>
    sticky[col] === null ? undefined : `position: sticky; left: ${sticky[col]}px; z-index: 2;`;

  const cellLines = $derived(gridLines === "both" ? "border-r border-border" : "");
  // `outline-none` sets the outline style to none, so each variant sets `solid` again. The
  // active cell keeps its ring while focus is anywhere in the grid, like a spreadsheet's cursor.
  const focusRing =
    "outline-none focus-visible:outline-solid focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-brand group-focus-within/grid:data-[active=true]:outline-solid group-focus-within/grid:data-[active=true]:outline-2 group-focus-within/grid:data-[active=true]:-outline-offset-2 group-focus-within/grid:data-[active=true]:outline-brand";
  // The active cell's column header and row number are tinted only while the grid has focus.
  const headerTint =
    "group-focus-within/grid:bg-[color-mix(in_oklab,var(--brand)_10%,var(--surface-subtle))]";

  // Opaque row colours: frozen cells sit over scrolled ones and must hide them.
  const rowBackground = (index: number, isSelected: boolean) =>
    isSelected
      ? "bg-[color-mix(in_oklab,var(--brand)_12%,var(--surface))]"
      : striped && index % 2 === 1
        ? "bg-surface-subtle"
        : "bg-surface";
</script>

<div data-slot="data-table" class="flex min-w-0 flex-col gap-2">
  {#if onFilterChange || toolbar}
    <div class="flex items-center gap-2">
      {#if onFilterChange}
        <div class="relative w-full max-w-64">
          <SearchIcon
            class="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            type="search"
            class="h-8 pl-7 text-sm"
            aria-label={m.table_filter({ label })}
            placeholder={m.table_filter_placeholder()}
            value={filter ?? ""}
            oninput={(event) => onFilterChange(event.currentTarget.value)}
          />
        </div>
      {/if}
      {#if toolbar}
        <div class="ml-auto flex items-center gap-1">{@render toolbar()}</div>
      {/if}
    </div>
  {/if}

  <div class="overflow-hidden rounded-lg border bg-surface shadow-xs">
    <!-- The scroll, sticky and row geometry is inline, not in classes, so the virtualizer
         measures the same box wherever the stylesheet has not loaded. -->
    <div bind:this={scroller} style:position="relative" style:overflow="auto" style:height>
      <div
        role="grid"
        tabindex="-1"
        aria-label={label}
        aria-rowcount={total + 1}
        aria-colcount={colCount}
        aria-multiselectable={selectable || undefined}
        class="group/grid text-[13px]"
        style:min-width="100%"
        style:width="max-content"
        {onkeydown}
      >
        <!-- Sticky and opaque, above the rows, so nothing shows through or slides under it
             (archive entry `sticky-headers-see-through-gaps-and-collision.md`). -->
        <div
          role="rowgroup"
          class="bg-surface-subtle"
          style:position="sticky"
          style:top="0"
          style:z-index="3"
        >
          <div
            role="row"
            aria-rowindex={1}
            class="border-b border-border-strong"
            style:display="grid"
            style:grid-template-columns={template}
            style:height="{headerHeight}px"
          >
            {#if rowNumbers}
              <div
                role="columnheader"
                data-cell="0:0"
                data-active={isActive(0, 0)}
                tabindex={isActive(0, 0) ? 0 : -1}
                class={cn("bg-surface-subtle", cellLines, focusRing)}
                style={stickyStyle(0)}
                onfocus={() => (active = { row: 0, col: 0 })}
              >
                <span class="sr-only">{m.table_row_number()}</span>
              </div>
            {/if}
            {#if selectable}
              <div
                role="columnheader"
                data-cell="0:{selectCol}"
                data-active={isActive(0, selectCol)}
                tabindex={isActive(0, selectCol) ? 0 : -1}
                class={cn(
                  "flex items-center justify-center bg-surface-subtle",
                  cellLines,
                  focusRing
                )}
                style={stickyStyle(selectCol)}
                onfocus={() => (active = { row: 0, col: selectCol })}
              >
                <input
                  type="checkbox"
                  tabindex="-1"
                  class="size-3.5 accent-brand"
                  aria-label={m.table_select_all()}
                  checked={allSelected}
                  indeterminate={someSelected}
                  onchange={toggleAll}
                />
              </div>
            {/if}
            {#each columns as column, index (column.id)}
              {@const col = index + offset}
              {@const direction = sortOf(column)}
              {@const canSort = column.sortable && onSortChange !== undefined}
              <!-- svelte-ignore a11y_click_events_have_key_events (the grid's keydown handles Enter and Space on the active cell) -->
              <div
                role="columnheader"
                data-cell="0:{col}"
                data-active={isActive(0, col)}
                tabindex={isActive(0, col) ? 0 : -1}
                aria-sort={column.sortable ? direction : undefined}
                aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight"
                class={cn(
                  "group/header relative flex items-center gap-1 bg-surface-subtle px-2 select-none",
                  column.align === "end" ? "justify-end text-right" : "text-left",
                  canSort && "cursor-pointer hover:bg-muted",
                  activeCell.col === col && headerTint,
                  cellLines,
                  col === lastFrozen && "border-r-border-strong",
                  focusRing
                )}
                style={stickyStyle(col)}
                onfocus={() => (active = { row: 0, col })}
                onclick={() => toggleSort(column)}
              >
                {#snippet sortIcon()}
                  {#if canSort}
                    {#if direction === "ascending"}
                      <ArrowUpIcon class="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                    {:else if direction === "descending"}
                      <ArrowDownIcon class="size-3.5 shrink-0 text-brand" aria-hidden="true" />
                    {:else}
                      <ChevronsUpDownIcon
                        class="size-3.5 shrink-0 text-text-muted opacity-0 group-hover/header:opacity-100 group-focus/header:opacity-100"
                        aria-hidden="true"
                      />
                    {/if}
                  {/if}
                {/snippet}
                <!-- The sort icon sits on the label's inner side, so it stays next to the words
                     in a right-aligned numeric column too. -->
                {#if column.align === "end"}{@render sortIcon()}{/if}
                <span class="flex min-w-0 flex-col leading-tight">
                  <span class="truncate font-medium text-text-primary">{column.header}</span>
                  {#if column.type}
                    <span class="truncate font-mono text-[11px] text-text-secondary">
                      {column.type}
                    </span>
                  {/if}
                </span>
                {#if column.align !== "end"}{@render sortIcon()}{/if}
                <!-- Drag to resize; the keyboard does the same with Alt and the arrows. -->
                <span
                  aria-hidden="true"
                  class="absolute top-0 -right-1 z-10 h-full w-2 cursor-col-resize after:absolute after:inset-y-1 after:left-1/2 after:w-px after:-translate-x-1/2 hover:after:bg-brand"
                  onpointerdown={(event) => startResize(event, index)}
                  onclick={(event) => event.stopPropagation()}
                ></span>
              </div>
            {/each}
            <div aria-hidden="true"></div>
          </div>
        </div>

        <div role="rowgroup" style:position="relative" style:height="{virtualizer.totalSize}px">
          {#each items as item (keyOf(item.index))}
            {@const row = rowOf(item.index)}
            {@const key = keyOf(item.index)}
            {@const rowIndex = item.index + 1}
            {@const isSelected = chosen.has(key)}
            {@const background = rowBackground(item.index, isSelected)}
            <div
              role="row"
              aria-rowindex={rowIndex + 1}
              aria-selected={selectable && row !== undefined ? isSelected : undefined}
              aria-busy={row === undefined || undefined}
              data-placeholder={row === undefined || undefined}
              class={cn("group/row border-b border-border", background)}
              style:position="absolute"
              style:inset-inline="0"
              style:top="0"
              style:display="grid"
              style:grid-template-columns={template}
              style:height="{item.size}px"
              style:transform="translateY({item.start}px)"
            >
              {#if rowNumbers}
                <div
                  role="rowheader"
                  data-cell="{rowIndex}:0"
                  data-active={isActive(rowIndex, 0)}
                  tabindex={isActive(rowIndex, 0) ? 0 : -1}
                  class={cn(
                    "flex items-center justify-end bg-surface-subtle px-2 font-mono text-[11px] text-text-muted tabular-nums",
                    activeCell.row === rowIndex && [
                      headerTint,
                      "group-focus-within/grid:text-brand",
                    ],
                    cellLines,
                    focusRing
                  )}
                  style={stickyStyle(0)}
                  onfocus={() => (active = { row: rowIndex, col: 0 })}
                >
                  {rowIndex}
                </div>
              {/if}
              {#if selectable}
                <div
                  role="gridcell"
                  data-cell="{rowIndex}:{selectCol}"
                  data-active={isActive(rowIndex, selectCol)}
                  tabindex={isActive(rowIndex, selectCol) ? 0 : -1}
                  class={cn("flex items-center justify-center", background, cellLines, focusRing)}
                  style={stickyStyle(selectCol)}
                  onfocus={() => (active = { row: rowIndex, col: selectCol })}
                >
                  {#if row !== undefined}
                    <input
                      type="checkbox"
                      tabindex="-1"
                      class="size-3.5 accent-brand"
                      aria-label={m.table_select_row({ row: rowIndex })}
                      checked={isSelected}
                      onchange={() => toggleRow(key)}
                    />
                  {/if}
                </div>
              {/if}
              {#each columns as column, index (column.id)}
                {@const col = index + offset}
                <div
                  role="gridcell"
                  data-cell="{rowIndex}:{col}"
                  data-active={isActive(rowIndex, col)}
                  tabindex={isActive(rowIndex, col) ? 0 : -1}
                  class={cn(
                    "flex min-w-0 items-center overflow-hidden px-2 whitespace-nowrap",
                    column.align === "end" && "justify-end font-mono text-[12px] tabular-nums",
                    sticky[col] !== null && background,
                    cellLines,
                    col === lastFrozen && "border-r-border-strong",
                    focusRing
                  )}
                  style={stickyStyle(col)}
                  onfocus={() => (active = { row: rowIndex, col })}
                >
                  {#if row === undefined}
                    <span class="h-3 w-3/4 rounded bg-muted motion-safe:animate-pulse"></span>
                  {:else if column.cell}
                    {@render column.cell(row)}
                  {:else if cellOf}
                    {@render cellOf(row, column)}
                  {:else}
                    <span class="truncate">{column.value?.(row) ?? ""}</span>
                  {/if}
                </div>
              {/each}
              <div aria-hidden="true"></div>
            </div>
          {/each}
        </div>
      </div>
    </div>

    {#if statusBar}
      <div
        class="flex items-center gap-3 border-t bg-surface-subtle px-3 py-1.5 text-xs text-text-secondary"
      >
        <span class="tabular-nums">
          {!windowed && list.length < total
            ? m.table_rows_loaded({
                loaded: numbers.format(list.length),
                total: numbers.format(total),
              })
            : m.table_rows({ count: total, shown: numbers.format(total) })}
        </span>
        {#if selectable && selectedCount > 0}
          <span class="tabular-nums"
            >{m.table_selected({ count: numbers.format(selectedCount) })}</span
          >
        {/if}
        {#if sort}
          <span class="ml-auto">
            {m.table_sorted_by({
              column: columns.find((c) => c.id === sort.column)?.header ?? sort.column,
            })}
          </span>
        {/if}
      </div>
    {/if}
  </div>
</div>
