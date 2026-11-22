<script lang="ts">
  import { m } from "#paraglide/messages.js";
  import { Pagination as PaginationPrimitive } from "bits-ui";
  import ChevronLeftIcon from "@lucide/svelte/icons/chevron-left";
  import { cn } from "#lib/utils.ts";
  import { buttonVariants } from "../button/index.js";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: PaginationPrimitive.PrevButtonProps = $props();
</script>

{#snippet Fallback()}
  <ChevronLeftIcon class={cn("cn-rtl-flip size-4", className)} />
  <span>{m.pagination_previous()}</span>
{/snippet}

<PaginationPrimitive.PrevButton
  bind:ref
  aria-label={m.pagination_previous_label()}
  class={cn(buttonVariants({ variant: "ghost" }), "pl-1.5!", className)}
  {...restProps}
>
  {#if children}
    {@render children?.()}
  {:else}
    {@render Fallback()}
  {/if}
</PaginationPrimitive.PrevButton>
