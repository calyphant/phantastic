<script lang="ts">
  import ChevronDownIcon from "@lucide/svelte/icons/chevron-down";
  import ChevronRightIcon from "@lucide/svelte/icons/chevron-right";
  import Self from "./PlanTreeNode.svelte";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import type { PlanNode } from "#lib/domain/query/explain.ts";
  import { m } from "#paraglide/messages.js";

  let {
    node,
    analyzed = false,
    depth = 0,
  }: {
    node: PlanNode;
    analyzed?: boolean;
    depth?: number;
  } = $props();

  let expanded = $state(true);
  const hasChildren = $derived(node.children.length > 0);
  const toggleLabel = $derived(
    expanded
      ? m.plan_collapse_node({ node: node.nodeType })
      : m.plan_expand_node({ node: node.nodeType })
  );
</script>

<li
  role="treeitem"
  aria-selected={false}
  aria-expanded={hasChildren ? expanded : undefined}
  aria-level={depth + 1}
>
  <div class="flex flex-wrap items-center gap-2 rounded px-2 py-1.5 text-xs hover:bg-muted/60">
    {#if hasChildren}
      <button
        type="button"
        class="inline-flex size-5 items-center justify-center rounded focus-visible:outline-2 focus-visible:outline-ring"
        aria-label={toggleLabel}
        onclick={() => (expanded = !expanded)}
      >
        {#if expanded}
          <ChevronDownIcon class="size-3.5" aria-hidden="true" />
        {:else}
          <ChevronRightIcon class="size-3.5" aria-hidden="true" />
        {/if}
      </button>
    {:else}
      <span class="inline-block size-5" aria-hidden="true"></span>
    {/if}
    <span class="font-semibold">{node.nodeType}</span>
    {#if node.relation}
      <span class="font-mono text-muted-foreground">{node.relation}</span>
    {/if}
    {#if node.indexName}
      <Badge variant="outline" class="font-mono text-xs">{node.indexName}</Badge>
    {/if}
    {#if node.startupCost !== null && node.totalCost !== null}
      <span class="font-mono text-muted-foreground">
        {m.plan_cost({ startup: node.startupCost, total: node.totalCost })}
      </span>
    {/if}
    {#if node.planRows !== null}
      <span class="font-mono text-muted-foreground">{m.plan_rows({ count: node.planRows })}</span>
    {/if}
    {#if analyzed && node.actualTotalTime !== null && node.actualRows !== null && node.actualLoops !== null}
      <Badge variant="secondary" class="font-mono text-xs">
        {m.plan_actual({
          time: node.actualTotalTime,
          rows: node.actualRows,
          loops: node.actualLoops,
        })}
      </Badge>
    {/if}
    {#if node.buffers && (node.buffers.sharedHit !== null || node.buffers.sharedRead !== null)}
      <Badge variant="outline" class="font-mono text-xs">
        {m.plan_buffers_fmt({
          hit: node.buffers.sharedHit !== null ? String(node.buffers.sharedHit) : m.query_unknown(),
          read:
            node.buffers.sharedRead !== null ? String(node.buffers.sharedRead) : m.query_unknown(),
        })}
      </Badge>
    {/if}
  </div>
  {#if node.filters.length > 0}
    <ul class="space-y-0.5 pl-9 font-mono text-xs text-muted-foreground">
      {#each node.filters as filter, idx (idx)}
        <li>{filter}</li>
      {/each}
    </ul>
  {/if}
  {#if hasChildren && expanded}
    <ul role="group" class="border-l border-border pl-4">
      {#each node.children as child (child.id)}
        <Self node={child} {analyzed} depth={depth + 1} />
      {/each}
    </ul>
  {/if}
</li>
