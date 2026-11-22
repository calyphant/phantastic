<script lang="ts">
  import type { Snippet } from "svelte";

  // One settings group: a titled card. `tone="danger"` marks a section whose action cannot be
  // undone (deleting the account), with the border as a second signal beside the words (C29).

  let {
    title,
    description,
    tone = "default",
    children,
    footer,
  }: {
    title: string;
    description?: string;
    tone?: "default" | "danger";
    children: Snippet;
    footer?: Snippet;
  } = $props();

  const id = $props.id();
</script>

<section
  aria-labelledby="{id}-title"
  class={[
    "rounded-xl border bg-surface shadow-(--elevation-sm)",
    tone === "danger" && "border-destructive/40",
  ]}
>
  <div class="flex flex-col gap-1 border-b px-5 py-4">
    <h2 id="{id}-title" class="text-[15px] font-medium">{title}</h2>
    {#if description}<p class="text-sm text-text-secondary">{description}</p>{/if}
  </div>
  <div class="px-5 py-5">{@render children()}</div>
  {#if footer}
    <div class="flex flex-wrap items-center justify-end gap-2 border-t bg-surface-subtle px-5 py-3">
      {@render footer()}
    </div>
  {/if}
</section>
