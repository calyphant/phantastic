<script lang="ts">
  import KeyRoundIcon from "@lucide/svelte/icons/key-round";
  import LinkIcon from "@lucide/svelte/icons/link";
  import { Handle, Position, type Node, type NodeProps } from "@xyflow/svelte";
  import { m } from "#paraglide/messages.js";
  import type { RelationData } from "./layout.ts";

  // One relation on the diagram (task 25): a link to its page when that page exists, so Tab moves
  // through the relations in list order and Enter opens one. A stub names a relation the diagram
  // does not draw: in another schema, or hidden by the filter.

  let { data }: NodeProps<Node<RelationData>> = $props();

  const KIND = {
    table: m.schemas_kind_table,
    view: m.schemas_kind_view,
    materialized_view: m.schemas_kind_materialized_view,
    stub: m.diagram_stub,
  } as const;
  const title = $derived(data.schema === data.current ? data.name : `${data.schema}.${data.name}`);
</script>

<Handle type="target" position={Position.Left} class="!opacity-0" isConnectable={false} />
<div
  class={[
    "grid w-[220px] rounded-md border bg-surface text-left text-xs shadow-sm",
    data.kind === "stub" && "border-dashed text-text-secondary",
  ]}
  data-testid={`diagram-node-${data.id}`}
  role="presentation"
  onmouseenter={() => data.onactive(data.id)}
  onmouseleave={() => data.onactive(null)}
  onfocusin={() => data.onactive(data.id)}
  onfocusout={() => data.onactive(null)}
>
  <div class="flex items-baseline justify-between gap-2 border-b px-2 py-1.5">
    {#if data.href}
      <!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- pathOf localises it -->
      <a
        href={data.href}
        class="nodrag truncate font-mono font-semibold text-primary underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >{title}</a
      >
    {:else}
      <span class="truncate font-mono font-semibold">{title}</span>
    {/if}
    <span class="shrink-0 text-[10px] text-text-secondary">{KIND[data.kind]()}</span>
  </div>
  {#if data.keys.length > 0}
    <ul class="grid gap-0.5 px-2 py-1">
      {#each data.keys as key (key.name)}
        <li class="flex items-center gap-1 font-mono">
          {#if key.primary}
            <KeyRoundIcon class="size-3" aria-hidden="true" /><span class="sr-only"
              >{m.diagram_primary_key()}</span
            >
          {/if}
          {#if key.foreign}
            <LinkIcon class="size-3" aria-hidden="true" /><span class="sr-only"
              >{m.diagram_foreign_key()}</span
            >
          {/if}
          <span class="truncate">{key.name}</span>
        </li>
      {/each}
      {#if data.moreKeys > 0}
        <li class="text-text-secondary">{m.diagram_more_keys({ count: data.moreKeys })}</li>
      {/if}
    </ul>
  {/if}
</div>
<Handle type="source" position={Position.Right} class="!opacity-0" isConnectable={false} />
