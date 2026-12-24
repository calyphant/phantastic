<script lang="ts" generics="T">
  import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import ChevronsUpDownIcon from "@lucide/svelte/icons/chevrons-up-down";
  import SearchIcon from "@lucide/svelte/icons/search";
  import type { Snippet } from "svelte";
  import { tick } from "svelte";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { getLocale } from "#paraglide/runtime.js";
  import {
    inRange,
    moveCell,
    rangeOf,
    toTsv,
    uniqueByKey,
    type Cell,
    type CellRange,
  } from "./grid.ts";
  import {
    columnWidth,
    gridTemplate,
    gutterWidths,
    minWidth,
    ROW_HEIGHT,
    stickyOffsets,
  } from "./layout.ts";
  import type { ActiveCell, Column, Density, MenuTarget, Sort } from "./types.ts";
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
    onCellActivate,
    activeBar,
    copyable = true,
    rowMarker,
    onColumnResize,
    density = "compact",
    gridLines = "both",
    rowNumbers = false,
    striped = false,
    statusBar = false,
    toolbar,
    height = "24rem",
    fill = false,
    contextMenu,
    headerMenu,
    empty,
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
    /** Enter or a double click on a body cell: the row and the column, to start an edit. */
    onCellActivate?: (row: T, column: string) => void;
    /** A bar above the grid about the active cell, such as a formula bar with its whole value. */
    activeBar?: Snippet<[ActiveCell<T>]>;
    /**
     * Cells can be selected as a block and copied. `false` for a share-link guest: no range, and
     * every copy from inside the table is stopped, native text selection included.
     */
    copyable?: boolean;
    /** Drawn in the row-number gutter after the number: presence, an unsaved mark, an action. */
    rowMarker?: Snippet<[T]>;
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
    /** Fill the parent's height instead of `height`; the parent must be a flex column. */
    fill?: boolean;
    /**
     * The items of the menu a right click opens on a cell, or Shift+F10 and the Menu key on the
     * active one. A cell outside the range becomes the active cell first, as in a sheet.
     */
    contextMenu?: Snippet<[MenuTarget<T>]>;
    /** A control at the end of each column's header, such as a column menu. */
    headerMenu?: Snippet<[Column<T>]>;
    /**
     * What to say when there are no rows. The header stays, with its sort, filter and column
     * menus, and this shows beneath it in the body's place.
     */
    empty?: Snippet;
  } = $props();

  const windowed = $derived(rowAt !== undefined);
  const list = $derived(windowed ? [] : uniqueByKey(rows, rowKey));
  const total = $derived(
    windowed ? Math.max(0, totalCount ?? 0) : Math.max(totalCount ?? list.length, list.length)
  );
  /** Rows the grid draws: every loaded row, or in window mode the whole result. */
  const count = $derived(windowed ? total : list.length);
  /** No rows and something to say about it: the scroll area shrinks to the header. */
  const showEmpty = $derived(empty !== undefined && count === 0);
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
  const headerHeight = $derived(Math.max(rowHeight, 32));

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

  /** Body cells are those under a column, below the header: what a range and a copy cover. */
  const isBody = (cell: Cell) => cell.row >= 1 && cell.col >= offset;

  // A block of cells, from the fixed corner (`anchor`) to the active cell, like a sheet's range.
  // `everything` is Ctrl+A: the whole result, without moving the active cell to its far corner.
  let anchor = $state<Cell | null>(null);
  let everything = $state(false);
  const range = $derived.by((): CellRange | null => {
    if (!copyable || count === 0 || columns.length === 0) return null;
    if (everything) return { top: 1, bottom: count, left: offset, right: colCount - 1 };
    if (!anchor || !isBody(anchor) || !isBody(activeCell)) return null;
    if (anchor.row === activeCell.row && anchor.col === activeCell.col) return null;
    return rangeOf(anchor, activeCell);
  });

  function clearRange() {
    anchor = null;
    everything = false;
  }

  /** The text of each loaded row of a block, and how many rows of it are not loaded. */
  function blockOf(block: CellRange) {
    const lines: string[][] = [];
    let missing = 0;
    for (let index = block.top; index <= block.bottom; index += 1) {
      const row = rowOf(index - 1);
      if (row === undefined) {
        missing += 1;
        continue;
      }
      const line: string[] = [];
      for (let col = block.left; col <= block.right; col += 1) {
        line.push(columns[col - offset].value?.(row) ?? "");
      }
      lines.push(line);
    }
    return { lines, missing };
  }

  // What a copy did, read out by the status bar for a few seconds.
  let notice = $state<string | null>(null);
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  function announce(text: string) {
    notice = text;
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => (notice = null), 3000);
  }

  /**
   * Ctrl+C on a cell: the range, or the active cell, as tab-separated text. A block with rows not
   * loaded yet is refused whole: a copy that silently leaves rows out reads as the full result.
   */
  function oncopy(event: ClipboardEvent) {
    if (!copyable) {
      event.preventDefault();
      return;
    }
    if (!(event.target as HTMLElement).dataset?.cell || !event.clipboardData) return;
    const block = range ?? (isBody(activeCell) ? rangeOf(activeCell, activeCell) : null);
    if (!block) return;
    event.preventDefault();
    const { lines, missing } = blockOf(block);
    if (missing > 0) {
      announce(m.table_copy_not_loaded({ missing: numbers.format(missing) }));
      return;
    }
    event.clipboardData.setData("text/plain", toTsv(lines));
    announce(
      m.table_copied({ cells: numbers.format(lines.length * (block.right - block.left + 1)) })
    );
  }

  /**
   * Copy the range, or the active cell, as Ctrl+C does, for a menu's Copy. The same rules hold:
   * nothing for a guest, and a block with rows not loaded is refused whole.
   */
  export async function copy(): Promise<boolean> {
    if (!copyable) return false;
    const block = range ?? (isBody(activeCell) ? rangeOf(activeCell, activeCell) : null);
    if (!block) return false;
    const { lines, missing } = blockOf(block);
    if (missing > 0) {
      announce(m.table_copy_not_loaded({ missing: numbers.format(missing) }));
      return false;
    }
    try {
      await navigator.clipboard.writeText(toTsv(lines));
    } catch {
      announce(m.table_copy_failed());
      return false;
    }
    announce(
      m.table_copied({ cells: numbers.format(lines.length * (block.right - block.left + 1)) })
    );
    return true;
  }

  // The cell a context menu was opened on; `null` when it was opened outside every cell.
  let menuCell = $state<Cell | null>(null);
  const menuTarget = $derived.by((): MenuTarget<T> | null => {
    if (!menuCell) return null;
    const cell = menuCell;
    const block = range ?? (isBody(cell) ? rangeOf(cell, cell) : null);
    return {
      row: cell.row >= 1 ? rowOf(cell.row - 1) : undefined,
      column: cell.col >= offset ? columns[cell.col - offset] : undefined,
      rowIndex: cell.row,
      activate: () => activate(cell),
      block: block
        ? { rows: block.bottom - block.top + 1, cols: block.right - block.left + 1 }
        : null,
    };
  });

  /** Which cell a context menu is for; a cell outside the range takes over, like a click. */
  function onMenuOpen(event: MouseEvent): boolean {
    const element = (event.target as HTMLElement).closest<HTMLElement>("[data-cell]");
    const [row, col] = (element?.dataset.cell ?? "").split(":").map(Number);
    if (!element || Number.isNaN(row) || Number.isNaN(col)) {
      menuCell = null;
      return false;
    }
    const cell = { row, col };
    if (!(range && isBody(cell) && inRange(range, row, col))) {
      clearRange();
      active = cell;
      element.focus({ preventScroll: true });
    }
    menuCell = cell;
    return true;
  }

  // Dragging across cells grows a range from where the press started.
  let dragging = false;
  function onCellPointerDown(event: PointerEvent, cell: Cell) {
    if (event.button !== 0 || !copyable) return;
    everything = false;
    if (event.shiftKey && isBody(activeCell)) {
      // Shift+click: the block from the cell already active to this one.
      event.preventDefault();
      anchor = anchor ?? activeCell;
      active = cell;
      (event.currentTarget as HTMLElement).focus({ preventScroll: true });
      return;
    }
    anchor = cell;
    dragging = true;
  }
  function onCellPointerEnter(event: PointerEvent, cell: Cell) {
    if (!dragging || (event.buttons & 1) === 0) return;
    active = cell;
    (event.currentTarget as HTMLElement).focus({ preventScroll: true });
  }
  $effect(() => {
    const stop = () => (dragging = false);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (noticeTimer) clearTimeout(noticeTimer);
    };
  });

  /**
   * Put focus back on the active cell, moved down or right, as after an edit made in a cell
   * (Enter goes down, Tab goes right). The cell editor sat inside the cell, so focus left with it.
   */
  export function focusActive(move: "stay" | "down" | "right" = "stay") {
    clearRange();
    const from = activeCell;
    const to =
      move === "down"
        ? { ...from, row: Math.min(count, from.row + 1) }
        : move === "right"
          ? { ...from, col: Math.min(colCount - 1, from.col + 1) }
          : from;
    return focusCell(to);
  }

  /** The active cell for `activeBar`: its row, its column, and its 1-based row position. */
  const current = $derived<ActiveCell<T>>({
    row: activeCell.row >= 1 ? rowOf(activeCell.row - 1) : undefined,
    column: activeCell.col >= offset ? columns[activeCell.col - offset] : undefined,
    rowIndex: activeCell.row,
    activate: () => activate(activeCell),
  });

  // Rows of empty cells under the last row, so the grid reads as a sheet to the bottom edge.
  let viewport = $state(0);
  $effect(() => {
    const element = scroller;
    if (!element) return;
    const observer = new ResizeObserver(() => (viewport = element.clientHeight));
    observer.observe(element);
    viewport = element.clientHeight;
    return () => observer.disconnect();
  });
  const ghosts = $derived(
    Math.min(
      100,
      Math.max(0, Math.ceil((viewport - headerHeight - virtualizer.totalSize) / rowHeight))
    )
  );

  // Focus work deferred to a later frame (the menu's close, a row drawn after a scroll) can land
  // after this table is gone: a filter picked from the menu re-renders it. Past that point it
  // would read this instance's torn-down state, so it stops instead.
  let alive = true;
  let refocusFrame = 0;
  $effect(() => () => {
    alive = false;
    cancelAnimationFrame(refocusFrame);
  });

  async function focusCell(cell: Cell) {
    if (!alive) return;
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
      if (!alive) return;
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
    if (!inGutter && row !== undefined) onCellActivate?.(row, columns[cell.col - offset].id);
  }

  function onkeydown(event: KeyboardEvent) {
    if (!(event.target as HTMLElement).dataset.cell) return;
    const cell = activeCell;
    const body = isBody(cell);
    if (event.key === "Escape" && range) {
      event.preventDefault();
      clearRange();
      return;
    }
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a") {
      // Never the browser's select-all of the page; every row only where copying is allowed.
      event.preventDefault();
      everything = copyable;
      return;
    }
    if (event.isComposing) return;
    if (event.key === " " || event.key === "Enter" || (event.key === "F2" && body)) {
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
    if (event.shiftKey && body && copyable) {
      // Shift with a move grows the range; it stays among the body cells.
      anchor = anchor ?? cell;
      everything = false;
      void focusCell({ row: Math.max(1, to.row), col: Math.max(offset, to.col) });
      return;
    }
    clearRange();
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

  // A range's cells, tinted over the row colour and opaque for the frozen ones.
  const rangeFill = "bg-[color-mix(in_oklab,var(--brand)_14%,var(--surface))]";

  // Opaque row colours: frozen cells sit over scrolled ones and must hide them.
  const rowBackground = (index: number, isSelected: boolean) =>
    isSelected
      ? "bg-[color-mix(in_oklab,var(--brand)_12%,var(--surface))]"
      : striped && index % 2 === 1
        ? "bg-surface-subtle"
        : "bg-surface";
</script>

<div data-slot="data-table" class={cn("flex min-w-0 flex-col gap-2", fill && "min-h-0 flex-1")}>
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

  <div
    class={cn(
      "overflow-hidden rounded-md border bg-surface shadow-xs",
      fill && "flex min-h-0 flex-1 flex-col",
      !copyable && "select-none"
    )}
    oncopy={copyable ? undefined : oncopy}
  >
    {#if activeBar}
      <div class="border-b bg-surface">{@render activeBar(current)}</div>
    {/if}
    <!-- The scroll, sticky and row geometry is inline, not in classes, so the virtualizer
         measures the same box wherever the stylesheet has not loaded. -->
    {#snippet scrollArea(props: Record<string, unknown>)}
      <div
        {...props}
        bind:this={scroller}
        style:position="relative"
        style:overflow="auto"
        style:height={fill || showEmpty ? undefined : height}
        style:flex={showEmpty ? "none" : fill ? "1 1 0%" : undefined}
        style:min-height={fill && !showEmpty ? "8rem" : undefined}
      >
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
          {oncopy}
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
              style:overflow="hidden"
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
                    (activeCell.col === col ||
                      (range && col >= range.left && col <= range.right)) &&
                      headerTint,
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
                  <span class="flex min-w-0 items-baseline gap-1.5 leading-tight">
                    <span class="truncate font-medium text-text-primary">{column.header}</span>
                    {#if column.type}
                      <span class="truncate font-mono text-[11px] font-normal text-text-secondary">
                        {column.type}
                      </span>
                    {/if}
                  </span>
                  {#if column.align !== "end"}{@render sortIcon()}{/if}
                  {#if headerMenu}
                    <!-- Its own clicks and presses never sort or resize the column. -->
                    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
                    <span
                      class="ml-auto flex shrink-0"
                      onclick={(event) => event.stopPropagation()}
                      onpointerdown={(event) => event.stopPropagation()}
                      >{@render headerMenu(column)}</span
                    >
                  {/if}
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
                      (activeCell.row === rowIndex ||
                        (range && rowIndex >= range.top && rowIndex <= range.bottom)) && [
                        headerTint,
                        "group-focus-within/grid:text-brand",
                      ],
                      cellLines,
                      focusRing
                    )}
                    style={stickyStyle(0)}
                    onfocus={() => (active = { row: rowIndex, col: 0 })}
                  >
                    {#if rowMarker && row !== undefined}{@render rowMarker(row)}{/if}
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
                  {@const picked = inRange(range, rowIndex, col)}
                  <div
                    role="gridcell"
                    data-cell="{rowIndex}:{col}"
                    data-active={isActive(rowIndex, col)}
                    data-in-range={picked || undefined}
                    aria-selected={range ? picked : undefined}
                    tabindex={isActive(rowIndex, col) ? 0 : -1}
                    class={cn(
                      "flex min-w-0 items-center overflow-hidden px-2 whitespace-nowrap select-none",
                      column.align === "end" && "justify-end font-mono text-[12px] tabular-nums",
                      sticky[col] !== null && background,
                      picked && rangeFill,
                      cellLines,
                      col === lastFrozen && "border-r-border-strong",
                      focusRing
                    )}
                    style={stickyStyle(col)}
                    onfocus={() => (active = { row: rowIndex, col })}
                    onpointerdown={(event) => onCellPointerDown(event, { row: rowIndex, col })}
                    onpointerenter={(event) => onCellPointerEnter(event, { row: rowIndex, col })}
                    ondblclick={() => row !== undefined && onCellActivate?.(row, column.id)}
                  >
                    {#if row === undefined}
                      <Skeleton class="h-3 w-3/4" />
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
          {#if ghosts > 0 && !showEmpty}
            <!-- Empty lines to the bottom edge, drawn only, never read or focused. -->
            <div aria-hidden="true" data-testid="grid-ghosts">
              {#each { length: ghosts }, ghost (ghost)}
                <div
                  class="border-b border-border/60"
                  style:display="grid"
                  style:grid-template-columns={template}
                  style:height="{rowHeight}px"
                >
                  {#each { length: colCount }, track (track)}
                    <div
                      class={cn(
                        track < offset && "bg-surface-subtle",
                        cellLines,
                        "border-border/60"
                      )}
                      style={stickyStyle(track)}
                    ></div>
                  {/each}
                  <div></div>
                </div>
              {/each}
            </div>
          {/if}
        </div>
      </div>
    {/snippet}
    {#if contextMenu}
      <ContextMenu.Root onOpenChange={(open) => !open && (menuCell = null)}>
        <ContextMenu.Trigger>
          {#snippet child({ props })}
            {@render scrollArea({
              ...props,
              oncontextmenu: (event: MouseEvent) => {
                if (onMenuOpen(event)) {
                  (props.oncontextmenu as ((event: MouseEvent) => void) | undefined)?.(event);
                } else if (!copyable) {
                  // Outside every cell there is no menu of ours, and a guest gets no Copy either.
                  event.preventDefault();
                }
              },
            })}
          {/snippet}
        </ContextMenu.Trigger>
        <ContextMenu.Content
          class="w-60"
          data-testid="cell-menu"
          onCloseAutoFocus={(event) => {
            // Back to the cell, unless an item moved focus somewhere on purpose (a dialog).
            event.preventDefault();
            refocusFrame = requestAnimationFrame(() => {
              if (!alive) return;
              const at = document.activeElement;
              if (!at || at === document.body || scroller?.contains(at)) void focusCell(activeCell);
            });
          }}
        >
          {#if menuTarget}{@render contextMenu(menuTarget)}{/if}
        </ContextMenu.Content>
      </ContextMenu.Root>
    {:else}
      {@render scrollArea({})}
    {/if}

    {#if empty && showEmpty}
      <!-- Outside the grid, so it reads as text and not as a row; it keeps the body's height so
           the page does not jump when the last row goes or the first arrives. -->
      <div
        class="grid place-items-center border-t p-6"
        style:flex={fill ? "1 1 0%" : undefined}
        style:min-height={fill ? "8rem" : `calc(${height} - ${headerHeight}px)`}
        data-testid="grid-empty-body"
      >
        {@render empty()}
      </div>
    {/if}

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
        {#if range}
          <span class="tabular-nums" data-testid="range-size">
            {m.table_range({
              rows: numbers.format(range.bottom - range.top + 1),
              cols: numbers.format(range.right - range.left + 1),
            })}
          </span>
        {/if}
        <span role="status" class="tabular-nums">{notice ?? ""}</span>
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
