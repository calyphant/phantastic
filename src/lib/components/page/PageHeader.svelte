<script lang="ts">
  import type { Snippet } from "svelte";

  // The top of a signed-in page: its one heading, a line on what it is for, and the page's main
  // action at the end. The type follows the home page's scale so the console reads as one site.

  let {
    title,
    lead,
    actions,
  }: {
    title: string;
    lead?: string;
    actions?: Snippet;
  } = $props();
</script>

<div class="mb-6 flex flex-wrap items-end justify-between gap-4">
  <div class="min-w-0">
    <h1 class="text-[24px] leading-tight font-medium tracking-[-0.02em] sm:text-[28px]">{title}</h1>
    {#if lead}
      <p class="mt-1.5 max-w-prose text-sm text-text-secondary">{lead}</p>
    {/if}
  </div>
  {#if actions}
    <div class="flex shrink-0 items-center gap-2">{@render actions()}</div>
  {/if}
</div>
