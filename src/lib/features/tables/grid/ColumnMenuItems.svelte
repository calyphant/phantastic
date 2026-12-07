<script lang="ts">
  import ArrowDownIcon from "@lucide/svelte/icons/arrow-down";
  import ArrowUpIcon from "@lucide/svelte/icons/arrow-up";
  import EyeIcon from "@lucide/svelte/icons/eye";
  import EyeOffIcon from "@lucide/svelte/icons/eye-off";
  import FilterIcon from "@lucide/svelte/icons/filter";
  import LockIcon from "@lucide/svelte/icons/lock";
  import TagIcon from "@lucide/svelte/icons/tag";
  import ListTreeIcon from "@lucide/svelte/icons/list-tree";
  import PencilIcon from "@lucide/svelte/icons/pencil";
  import TypeIcon from "@lucide/svelte/icons/type";
  import XIcon from "@lucide/svelte/icons/x";
  import type { ColumnInfo } from "#lib/api/index.ts";
  import * as ContextMenu from "#lib/components/ui/context-menu/index.ts";
  import * as DropdownMenu from "#lib/components/ui/dropdown-menu/index.ts";
  import { filterOperators, sortable } from "#lib/domain/tables/grid.ts";
  import { m } from "#paraglide/messages.js";
  import type { GridState } from "./grid-state.svelte.ts";
  import type { ColumnStructure } from "./structure.ts";

  // What can be done with one column (Phase 4 task 54, D19), the same in the header's menu and in
  // a cell's right-click menu: sort, filter, hide from this view, and, for an owner or admin, the
  // display column and masking (D20). Rename, change type and add index (Phase 5 task 45, D16)
  // change the schema: they open the Structure panel's own editors, through the schema-change
  // flow, rather than acting here.

  let {
    kind,
    grid,
    column,
    onfilter,
    ondisplay,
    onmask,
    onunmask,
    structure,
  }: {
    kind: "dropdown" | "context";
    grid: GridState;
    column: ColumnInfo;
    /** Start a filter on the column in the filter bar. */
    onfilter: (name: string) => void;
    ondisplay: (column: ColumnInfo) => void;
    onmask: (column: ColumnInfo) => void;
    onunmask: (column: ColumnInfo) => void;
    /** Set where the schema editors show; see `ColumnStructure`. */
    structure?: ColumnStructure;
  } = $props();

  const ui = $derived(kind === "context" ? ContextMenu : DropdownMenu);
  const masked = $derived(grid.sensitive.includes(column.name));
  const canSort = $derived(sortable(masked));
  const sortedHere = $derived(grid.sort?.column === column.name ? grid.sort.direction : null);
  const canFilter = $derived(filterOperators(column, masked).length > 0);
  const canHide = $derived(grid.visibleColumns.length > 1);
  const canDisplay = $derived(grid.canSetDisplay && !masked && grid.displayColumn !== column.name);
</script>

<ui.Group>
  <ui.Label class="font-mono text-xs text-text-secondary">{column.name}</ui.Label>
  {#if canSort}
    <ui.Item
      onSelect={() => (grid.sort = { column: column.name, direction: "asc" })}
      disabled={sortedHere === "asc"}
    >
      <ArrowUpIcon aria-hidden="true" />{m.column_sort_asc()}
    </ui.Item>
    <ui.Item
      onSelect={() => (grid.sort = { column: column.name, direction: "desc" })}
      disabled={sortedHere === "desc"}
    >
      <ArrowDownIcon aria-hidden="true" />{m.column_sort_desc()}
    </ui.Item>
    {#if sortedHere}
      <ui.Item onSelect={() => (grid.sort = null)}>
        <XIcon aria-hidden="true" />{m.column_sort_clear()}
      </ui.Item>
    {/if}
  {/if}
  {#if canFilter}
    <ui.Item onSelect={() => onfilter(column.name)}>
      <FilterIcon aria-hidden="true" />{m.column_filter()}
    </ui.Item>
  {/if}
  {#if canHide}
    <ui.Item onSelect={() => (grid.hidden = [...grid.hidden, column.name])}>
      <EyeOffIcon aria-hidden="true" />{m.column_hide()}
    </ui.Item>
  {/if}
</ui.Group>
{#if canDisplay || grid.canMask}
  <ui.Separator />
  <ui.Group>
    {#if canDisplay}
      <ui.Item onSelect={() => ondisplay(column)}>
        <TagIcon aria-hidden="true" />{m.column_use_display()}
      </ui.Item>
    {/if}
    {#if grid.canMask && !masked}
      <ui.Item onSelect={() => onmask(column)}>
        <LockIcon aria-hidden="true" />{m.column_mask()}
      </ui.Item>
    {:else if grid.canMask}
      <ui.Item onSelect={() => onunmask(column)}>
        <EyeIcon aria-hidden="true" />{m.column_unmask()}
      </ui.Item>
    {/if}
  </ui.Group>
{/if}
{#if structure}
  <ui.Separator />
  <ui.Group>
    <ui.Item
      disabled={structure.blocked !== null}
      title={structure.blocked ?? undefined}
      onSelect={() => structure.open(column.name, "rename")}
    >
      <PencilIcon aria-hidden="true" />{m.column_rename()}
    </ui.Item>
    <ui.Item
      disabled={structure.blocked !== null}
      title={structure.blocked ?? undefined}
      onSelect={() => structure.open(column.name, "type")}
    >
      <TypeIcon aria-hidden="true" />{m.column_change_type()}
    </ui.Item>
    <ui.Item
      disabled={structure.blocked !== null}
      title={structure.blocked ?? undefined}
      onSelect={() => structure.open(column.name, "index")}
    >
      <ListTreeIcon aria-hidden="true" />{m.column_add_index()}
    </ui.Item>
  </ui.Group>
{/if}
