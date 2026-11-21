<script lang="ts">
  import { m } from "#paraglide/messages.js";
  import { Pagination as PaginationPrimitive } from "bits-ui";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import { buttonVariants } from "#lib/components/ui/button/index.ts";
  import { cn } from "#lib/utils.ts";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: PaginationPrimitive.NextButtonProps = $props();
</script>

<PaginationPrimitive.NextButton
  bind:ref
  aria-label={m.pagination_next_label()}
  class={cn(buttonVariants({ variant: "ghost", size: "default" }), "pr-1.5!", className)}
  {...restProps}
>
  <span class="hidden sm:block">{m.pagination_next()}</span>
  <ChevronRightIcon data-icon="inline-end" class="cn-rtl-flip" />
</PaginationPrimitive.NextButton>
