<script lang="ts">
  import type { Component, Snippet } from "svelte";

  let {
    title,
    description,
    icon: Icon,
    action,
  }: {
    title: string;
    description?: string;
    /** A lucide icon; it is decoration, so the title carries the meaning. */
    icon?: Component;
    /** The next step, such as a "Create" button, when the viewer can take one. */
    action?: Snippet;
  } = $props();
</script>

<div
  data-slot="empty-state"
  class="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center"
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
