<script lang="ts">
  import type { Component, Snippet } from "svelte";

  let {
    title,
    description,
    icon: Icon,
    action,
    bordered = true,
  }: {
    title: string;
    description?: string;
    /** A lucide icon; it is decoration, so the title carries the meaning. */
    icon?: Component;
    /** The next step, such as a "Create" button, when the viewer can take one. */
    action?: Snippet;
    /** `false` where a frame already holds it, such as the body of an empty grid. */
    bordered?: boolean;
  } = $props();
</script>

<div
  data-slot="empty-state"
  class={[
    "flex flex-col items-center gap-2 px-6 py-10 text-center",
    bordered && "rounded-lg border border-dashed",
  ]}
>
  {#if Icon}
    <Icon class="size-8 text-muted-foreground" aria-hidden="true" />
  {/if}
  <p class="font-medium">{title}</p>
  {#if description}
    <p class="max-w-prose text-sm text-muted-foreground">{description}</p>
  {/if}
  {#if action}
    <div class="mt-2">{@render action()}</div>
  {/if}
</div>
