<script lang="ts">
  import { Calendar as CalendarPrimitive } from "bits-ui";
  import { cn } from "#lib/utils.ts";

  let {
    ref = $bindable(null),
    class: className,
    children,
    ...restProps
  }: CalendarPrimitive.HeaderProps = $props();
</script>

<!--
  bits-ui renders a <header>, which is a banner landmark wherever it is not inside main or a
  sectioning element, and the date picker portals the calendar to <body>. A <div> keeps the
  page to one banner (axe landmark-banner-is-top-level).
-->
<CalendarPrimitive.Header bind:ref {...restProps}>
  {#snippet child({ props })}
    <div
      {...props}
      class={cn(
        "flex h-(--cell-size) w-full items-center justify-center gap-1.5 text-sm font-medium",
        className
      )}
    >
      {@render children?.()}
    </div>
  {/snippet}
</CalendarPrimitive.Header>
