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
    rowNumbers = false,
    statusBar = false,
    wide = false,
    onColumnResize,
    onCellActivate,
    copyable = true,
    emptyText,
  }: {
    rows: Row[];
    totalCount?: number;
    onSort?: (sort: Sort | null) => void;
    onEndReached?: () => void;
    selectable?: boolean;
    rowNumbers?: boolean;
    statusBar?: boolean;
    /** Ten extra columns, to scroll sideways past a frozen first column. */
    wide?: boolean;
    onColumnResize?: (column: string, width: number) => void;
    onCellActivate?: (row: Row, column: string) => void;
    copyable?: boolean;
    /** Said under the header when there are no rows. */
    emptyText?: string;
  } = $props();

  const extra = Array.from({ length: 10 }, (_, i) => ({
    id: `x${i}`,
    header: `Extra ${i}`,
    value: (row: Row) => `${row.id}-${i}`,
  }));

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
    { id: "name", header: "Name", value: (row) => row.name, sortable: true, frozen: wide },
    { id: "size", header: "Size", type: "int8", value: (row) => String(row.size), align: "end" },
    ...(wide ? extra : []),
  ]}
  {rowNumbers}
  {statusBar}
  {onColumnResize}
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
  {onCellActivate}
  {copyable}
  empty={emptyText === undefined ? undefined : noRows}
  height="12rem"
/>
{#snippet noRows()}<p>{emptyText}</p>{/snippet}
<output data-testid="selected">{[...selected].join(",")}</output>
<output data-testid="filter">{filter}</output>
