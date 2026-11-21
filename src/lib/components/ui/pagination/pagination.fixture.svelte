<script lang="ts">
  import * as Pagination from "./index.ts";

  let { page = $bindable(1) }: { page?: number } = $props();
</script>

<Pagination.Root count={50} perPage={10} bind:page>
  {#snippet children({ pages, currentPage })}
    <Pagination.Content>
      <Pagination.Item><Pagination.Previous /></Pagination.Item>
      {#each pages as item (item.key)}
        {#if item.type === "ellipsis"}
          <Pagination.Item><Pagination.Ellipsis /></Pagination.Item>
        {:else}
          <Pagination.Item>
            <Pagination.Link page={item} isActive={currentPage === item.value}>
              {item.value}
            </Pagination.Link>
          </Pagination.Item>
        {/if}
      {/each}
      <Pagination.Item><Pagination.Next /></Pagination.Item>
    </Pagination.Content>
  {/snippet}
</Pagination.Root>
