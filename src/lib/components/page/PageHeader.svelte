<script lang="ts">
  import type { Snippet } from "svelte";

  // The top of a signed-in page: its one heading, a line on what it is for, and the page's main
  // action at the end. The type follows the home page's scale so the console reads as one site.

  let {
    title,
    lead,
    actions,
    compact = false,
  }: {
    title: string;
    lead?: string;
    actions?: Snippet;
    /** One short line, for a page whose work surface needs the height (the table grid). */
    compact?: boolean;
  } = $props();
</script>

<div
  class={[
    "flex flex-wrap justify-between",
    compact ? "mb-3 items-center gap-2" : "mb-6 items-end gap-4",
  ]}
>
  {#if compact}
    <div class="flex min-w-0 items-baseline gap-2">
      <h1 class="truncate text-[18px] leading-tight font-medium tracking-[-0.01em]">{title}</h1>
      {#if lead}<p class="truncate font-mono text-xs text-text-secondary">{lead}</p>{/if}
    </div>
  {:else}
    <div class="min-w-0">
      <h1 class="text-[24px] leading-tight font-medium tracking-[-0.02em] sm:text-[28px]">
        {title}
      </h1>
      {#if lead}
        <p class="mt-1.5 max-w-prose text-sm text-text-secondary">{lead}</p>
      {/if}
    </div>
  {/if}
  {#if actions}
    <div class="flex shrink-0 items-center gap-2">{@render actions()}</div>
  {/if}
</div>
