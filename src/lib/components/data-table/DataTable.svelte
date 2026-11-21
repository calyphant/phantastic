<script lang="ts" generics="T">
  import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import ArrowUpDownIcon from "@lucide/svelte/icons/arrow-up-down";
  import SearchIcon from "@lucide/svelte/icons/search";
  import { tick } from "svelte";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { moveCell, uniqueByKey, type Cell } from "./grid.ts";
  import type { Column, Sort } from "./types.ts";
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
    rowHeight = 36,
    height = "24rem",
  }: {
    /** The rows loaded so far, in the server's order. */
    rows: readonly T[];
    columns: readonly Column<T>[];
    /** A stable, unique key per row (an id, or stable fields plus the index for rows without). */
    rowKey: (row: T) => string;
    /** Names the grid, such as "Rows of public.users". */
    label: string;
    /** Rows the server has, for `aria-rowcount`, when more than are loaded. */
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
    rowHeight?: number;
    height?: string;
  } = $props();

  const list = $derived(uniqueByKey(rows, rowKey));
  const total = $derived(Math.max(totalCount ?? list.length, list.length));
  const selectable = $derived(onSelectionChange !== undefined);
  const chosen = $derived(selected ?? new Set<string>());
  // The selection column, when shown, is column 0 for the keyboard.
  const offset = $derived(selectable ? 1 : 0);
  const colCount = $derived(columns.length + offset);
  const template = $derived(
    [...(selectable ? ["2.5rem"] : []), ...columns.map((c) => c.width ?? "minmax(8rem, 1fr)")].join(
      " "
    )
  );

  let scroller = $state<HTMLDivElement>();

  const virtualizer = createRowVirtualizer(() => ({
    count: list.length,
    scrollElement: scroller,
    rowHeight,
    overscan: 8,
  }));

  const items = $derived(virtualizer.items);

  // Ask for the next page once, when the last loaded row is drawn and the server has more.
  let askedAt = -1;
  $effect(() => {
    const last = items.at(-1);
    if (!last || !onEndReached) return;
    if (last.index === list.length - 1 && list.length < total && askedAt !== list.length) {
      askedAt = list.length;
      onEndReached();
    }
  });

  // One cell holds the tab stop (roving tabindex): Tab enters and leaves the grid once.
  let active = $state<Cell>({ row: 0, col: 0 });
  const activeCell = $derived({
    row: Math.min(active.row, list.length),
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

  const allSelected = $derived(list.length > 0 && list.every((row) => chosen.has(rowKey(row))));
  const someSelected = $derived(!allSelected && list.some((row) => chosen.has(rowKey(row))));

  function toggleAll() {
    onSelectionChange?.(allSelected ? new Set() : new Set(list.map(rowKey)));
  }

  /** Space or Enter on the active cell: sort from a header, select from a selection cell. */
  function activate(cell: Cell) {
    if (selectable && cell.col === 0) {
      if (cell.row === 0) toggleAll();
      else toggleRow(rowKey(list[cell.row - 1]));
      return;
    }
    if (cell.row === 0) toggleSort(columns[cell.col - offset]);
  }

  function onkeydown(event: KeyboardEvent) {
    if (!(event.target as HTMLElement).dataset.cell) return;
    if (event.key === " " || event.key === "Enter") {
      event.preventDefault();
      activate(activeCell);
      return;
    }
    const visible = scroller ? Math.floor((scroller.clientHeight - rowHeight) / rowHeight) : 1;
    const to = moveCell(
      event.key,
      activeCell,
      { rows: list.length, cols: colCount, page: visible },
      event.ctrlKey || event.metaKey
    );
    if (!to) return;
    event.preventDefault();
    void focusCell(to);
  }

  const sortOf = (column: Column<T>) =>
    sort?.column === column.id ? (sort.direction === "asc" ? "ascending" : "descending") : "none";

  const tabIndex = (row: number, col: number) =>
    activeCell.row === row && activeCell.col === col ? 0 : -1;
</script>

<div data-slot="data-table" class="flex flex-col gap-2">
  {#if onFilterChange}
    <div class="relative max-w-xs">
      <SearchIcon
        class="pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        type="search"
        class="pl-8"
        aria-label={m.table_filter({ label })}
        placeholder={m.table_filter_placeholder()}
        value={filter ?? ""}
        oninput={(event) => onFilterChange(event.currentTarget.value)}
      />
    </div>
  {/if}

  <div
    bind:this={scroller}
    role="grid"
    tabindex="-1"
    aria-label={label}
    aria-rowcount={total + 1}
    aria-colcount={colCount}
    aria-multiselectable={selectable || undefined}
    class="rounded-md border bg-surface text-sm"
    style:position="relative"
    style:overflow="auto"
    style:height
    {onkeydown}
  >
    <!-- Sticky and opaque, above the rows, so nothing shows through or slides under it
         (archive entry `sticky-headers-see-through-gaps-and-collision.md`). -->
    <!-- The geometry the virtualizer measures is inline, not in classes, so it holds wherever
         the stylesheet has not loaded. -->
    <div
      role="rowgroup"
      class="border-b bg-surface-subtle"
      style:position="sticky"
      style:top="0"
      style:z-index="10"
    >
      <div
        role="row"
        aria-rowindex={1}
        class="items-center"
        style:display="grid"
        style:grid-template-columns={template}
        style:height="{rowHeight}px"
      >
        {#if selectable}
          <div
            role="columnheader"
            data-cell="0:0"
            tabindex={tabIndex(0, 0)}
            class="flex h-full items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            onfocus={() => (active = { row: 0, col: 0 })}
          >
            <input
              type="checkbox"
              tabindex="-1"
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
          <!-- svelte-ignore a11y_click_events_have_key_events (the grid's keydown handles Enter and Space on the active cell) -->
          <div
            role="columnheader"
            data-cell="0:{col}"
            tabindex={tabIndex(0, col)}
            aria-sort={column.sortable ? direction : undefined}
            class={cn(
              "flex h-full items-center gap-1 truncate px-3 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              column.sortable && onSortChange && "cursor-pointer select-none hover:bg-muted"
            )}
            onfocus={() => (active = { row: 0, col })}
            onclick={() => toggleSort(column)}
          >
            <span class="truncate">{column.header}</span>
            {#if column.sortable && onSortChange}
              {#if direction === "ascending"}
                <ArrowUpIcon class="size-3.5 shrink-0" aria-hidden="true" />
              {:else if direction === "descending"}
                <ArrowDownIcon class="size-3.5 shrink-0" aria-hidden="true" />
              {:else}
                <ArrowUpDownIcon
                  class="size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
              {/if}
            {/if}
          </div>
        {/each}
      </div>
    </div>

    <div role="rowgroup" style:position="relative" style:height="{virtualizer.totalSize}px">
      {#each items as item (rowKey(list[item.index]))}
        {@const row = list[item.index]}
        {@const key = rowKey(row)}
        {@const rowIndex = item.index + 1}
        <div
          role="row"
          aria-rowindex={rowIndex + 1}
          aria-selected={selectable ? chosen.has(key) : undefined}
          class={cn("items-center border-b", chosen.has(key) && "bg-accent")}
          style:grid-template-columns={template}
          style:position="absolute"
          style:inset-inline="0"
          style:top="0"
          style:display="grid"
          style:height="{item.size}px"
          style:transform="translateY({item.start}px)"
        >
          {#if selectable}
            <div
              role="gridcell"
              data-cell="{rowIndex}:0"
              tabindex={tabIndex(rowIndex, 0)}
              class="flex h-full items-center justify-center outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              onfocus={() => (active = { row: rowIndex, col: 0 })}
            >
              <input
                type="checkbox"
                tabindex="-1"
                aria-label={m.table_select_row({ row: rowIndex })}
                checked={chosen.has(key)}
                onchange={() => toggleRow(key)}
              />
            </div>
          {/if}
          {#each columns as column, index (column.id)}
            {@const col = index + offset}
            <div
              role="gridcell"
              data-cell="{rowIndex}:{col}"
              tabindex={tabIndex(rowIndex, col)}
              class="h-full truncate px-3 leading-[var(--row-h)] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              style:--row-h="{item.size}px"
              onfocus={() => (active = { row: rowIndex, col })}
            >
              {#if column.cell}
                {@render column.cell(row)}
              {:else}
                {column.value?.(row) ?? ""}
              {/if}
            </div>
          {/each}
        </div>
      {/each}
    </div>
  </div>
</div>
