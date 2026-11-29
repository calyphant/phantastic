<script lang="ts">
  import DataTable from "./DataTable.svelte";

  // Window mode over a result of `total` rows, of which only `loaded` indices have data.
  interface Row {
    id: string;
    name: string;
  }

  let {
    total,
    loaded,
    onRangeChange,
  }: {
    total: number;
    /** Which indices are loaded; everything else is a placeholder. */
    loaded: (index: number) => boolean;
    onRangeChange?: (start: number, end: number) => void;
  } = $props();
</script>

<DataTable
  rows={[]}
  totalCount={total}
  rowAt={(index): Row | undefined =>
    loaded(index) ? { id: `r${index}`, name: `row_${index}` } : undefined}
  {onRangeChange}
  label="Rows of public.big"
  rowKey={(row) => row.id}
  columns={[{ id: "name", header: "Name", value: (row) => row.name }]}
  rowNumbers
  statusBar
  height="12rem"
/>
