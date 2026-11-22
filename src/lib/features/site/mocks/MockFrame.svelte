<script lang="ts">
  import type { Snippet } from "svelte";
  import { cn } from "#lib/utils.ts";

  // A still of the console for the public site. It is decoration, so the whole frame is hidden
  // from assistive technology and the figure around it carries one sentence instead.
  let { class: className, children }: { class?: string; children: Snippet } = $props();
</script>

<div
  aria-hidden="true"
  class={cn(
    "overflow-hidden rounded-xl border bg-surface text-[13px] text-foreground shadow-[var(--elevation-xl)] select-none",
    className
  )}
>
  {@render children()}
</div>
