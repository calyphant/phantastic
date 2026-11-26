<script lang="ts">
  import Unknown from "#lib/components/states/Unknown.svelte";
  import { cn } from "#lib/utils.ts";
  import { m } from "#paraglide/messages.js";
  import { MASK_PLACEHOLDER } from "#lib/domain/values/decode.ts";
  import type { CellDisplay } from "../cell-format.ts";

  // One cell's reading (task 25). NULL is a marked empty, never blank; a masked value is the
  // mask with "Masked" for a screen reader; a value that cannot be read is Unknown (C43).

  let { display, computed = false }: { display: CellDisplay; computed?: boolean } = $props();
</script>

{#if display.kind === "null"}
  <span class="text-[11px] tracking-wide text-text-muted uppercase" data-cell-kind="null"
    >{m.grid_null()}</span
  >
{:else if display.kind === "masked"}
  <span data-cell-kind="masked"
    ><span aria-hidden="true" class="text-text-muted">{MASK_PLACEHOLDER}</span><span class="sr-only"
      >{m.grid_masked()}</span
    ></span
  >
{:else if display.kind === "unknown"}
  <Unknown reason={m.grid_unreadable()} />
{:else if display.kind === "default"}
  <span class="text-text-muted italic">{m.grid_default()}</span>
{:else}
  <span
    class={cn(
      "truncate",
      display.mono && "font-mono text-[12px]",
      computed && "text-text-secondary"
    )}
    title={display.full ?? undefined}
    aria-hidden={display.full ? "true" : undefined}
    data-cell-kind="text"
  >
    {#if display.datetime}
      <time datetime={display.datetime}>{display.text}</time>
    {:else}
      {display.text}
    {/if}
  </span>
  <!-- A cut value is read whole by a screen reader, and shown whole on hover (title). -->
  {#if display.full}<span class="sr-only">{display.full}</span>{/if}
{/if}
