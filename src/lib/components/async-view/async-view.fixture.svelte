<script lang="ts">
  import type { Access } from "#lib/domain/access/can.ts";
  import AsyncView from "./AsyncView.svelte";

  let {
    query,
    access,
  }: {
    query: {
      status: "pending" | "error" | "success";
      data: string[] | undefined;
      error: unknown;
      refetch?: () => unknown;
    };
    access?: Access;
  } = $props();
</script>

<AsyncView
  {query}
  {access}
  isEmpty={(rows) => rows.length === 0}
  warnings={(rows) => (rows.length > 2 ? ["Only the first rows are shown"] : [])}
  emptyTitle="No tables"
>
  {#snippet success(rows)}
    <ul>
      {#each rows as row (row)}
        <li>{row}</li>
      {/each}
    </ul>
  {/snippet}
</AsyncView>
