<script lang="ts">
  import EllipsisVerticalIcon from "@lucide/svelte/icons/ellipsis-vertical";
  import type { ColumnInfo } from "#lib/api/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import { m } from "#paraglide/messages.js";
  import ColumnMenuItems from "./ColumnMenuItems.svelte";
  import type { GridState } from "./grid-state.svelte.ts";
  import type { ColumnStructure } from "./structure.ts";

  // The menu at the end of a column's header (Phase 4 task 54), a shortcut for the pointer. It is
  // out of the tab order and hidden from assistive technology, so the header is named by its
  // column and type alone: from the keyboard, Shift+F10 or the Menu key on the header opens the
  // same items as a context menu.

  let {
    grid,
    column,
    onfilter,
    ondisplay,
    onmask,
    onunmask,
    structure,
  }: {
    grid: GridState;
    column: ColumnInfo;
    onfilter: (name: string) => void;
    ondisplay: (column: ColumnInfo) => void;
    onmask: (column: ColumnInfo) => void;
    onunmask: (column: ColumnInfo) => void;
    structure?: ColumnStructure;
  } = $props();
</script>

<DropdownMenu.Root>
  <DropdownMenu.Trigger
    tabindex={-1}
    aria-hidden="true"
    class="flex size-5 items-center justify-center rounded text-text-muted opacity-0 group-hover/header:opacity-100 group-focus/header:opacity-100 hover:bg-muted hover:text-text-primary focus-visible:opacity-100 data-[state=open]:opacity-100"
    aria-label={m.column_menu({ column: column.name })}
    data-testid="column-menu-{column.name}"
  >
    <EllipsisVerticalIcon size={14} aria-hidden="true" />
  </DropdownMenu.Trigger>
  <DropdownMenu.Content class="w-56" align="end">
    <ColumnMenuItems
      kind="dropdown"
      {grid}
      {column}
      {onfilter}
      {ondisplay}
      {onmask}
      {onunmask}
      {structure}
    />
  </DropdownMenu.Content>
</DropdownMenu.Root>
