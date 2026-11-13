<script lang="ts">
  import { Select as SelectPrimitive } from "bits-ui";
  import { cn, type WithoutChild } from "#lib/utils.ts";

  let {
    ref = $bindable(null),
    class: className,
    ...restProps
  }: WithoutChild<SelectPrimitive.ValueProps> = $props();
</script>

<SelectPrimitive.Value bind:ref data-slot="select-value" class={cn(className)} {...restProps} />
