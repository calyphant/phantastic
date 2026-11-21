<script lang="ts">
  import DataTable from "./DataTable.svelte";
  import type { Sort } from "./types.ts";

  interface Row {
    id: string;
    name: string;
    size: number;
  }

  let {
    rows,
    totalCount,
    onSort,
    onEndReached,
    selectable = false,
  }: {
    rows: Row[];
    totalCount?: number;
    onSort?: (sort: Sort | null) => void;
    onEndReached?: () => void;
    selectable?: boolean;
  } = $props();

  let sort = $state<Sort | null>(null);
  let selected = $state(new Set<string>());
  let filter = $state("");
</script>

<DataTable
  {rows}
  {totalCount}
  label="Tables"
  rowKey={(row) => row.id}
  columns={[
    { id: "name", header: "Name", value: (row) => row.name, sortable: true },
    { id: "size", header: "Size", value: (row) => String(row.size) },
  ]}
  {sort}
  onSortChange={(next) => {
    sort = next;
    onSort?.(next);
  }}
  {filter}
  onFilterChange={(next) => (filter = next)}
  {selected}
  onSelectionChange={selectable ? (next) => (selected = next) : undefined}
  {onEndReached}
  height="12rem"
/>
<output data-testid="selected">{[...selected].join(",")}</output>
<output data-testid="filter">{filter}</output>
