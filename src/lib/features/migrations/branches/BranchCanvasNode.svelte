<script lang="ts" module>
  import type { BranchNode } from "#lib/domain/migrations/branches.ts";

  /** What a canvas node carries: the branch node, and the callbacks to open it or mark it. */
  export type BranchNodeData = BranchNode & {
    /** Open the node's branch panel. */
    onSelect: (seriesId: string) => void;
    /** Mark this node while the pointer or focus is on it. */
    onactive: (id: string | null) => void;
  };
</script>

<script lang="ts">
  import { Handle, Position, type Node, type NodeProps } from "@xyflow/svelte";
  import StatusBadge from "#lib/components/badges/StatusBadge.svelte";
  import { cn } from "#lib/utils.ts";

  // One branch or migration on the canvas (Phase 6 task 58, D24): a button, so Tab moves through
  // the nodes and Enter opens the branch's panel. Node style follows `execution_status`: applied
  // is solid, pending is outlined, failed is red, skipped is greyed with a strikethrough,
  // superseded is muted. Inactive branches are dimmed.

  let { data }: NodeProps<Node<BranchNodeData>> = $props();

  const statusClass = $derived(
    data.kind === "series"
      ? "border-primary/60 font-semibold"
      : data.executionStatus === "applied"
        ? "border-primary"
        : data.executionStatus === "failed"
          ? "border-destructive text-destructive"
          : data.executionStatus === "skipped"
            ? "border-dashed opacity-60 line-through"
            : data.executionStatus === "superseded"
              ? "opacity-60"
              : "border-dashed"
  );
</script>

<Handle type="target" position={Position.Left} class="!opacity-0" isConnectable={false} />
<button
  type="button"
  onclick={() => data.onSelect(data.seriesId)}
  onmouseenter={() => data.onactive(data.id)}
  onmouseleave={() => data.onactive(null)}
  onfocusin={() => data.onactive(data.id)}
  onfocusout={() => data.onactive(null)}
  class={cn(
    "grid w-[200px] rounded-md border bg-surface px-2 py-1.5 text-left text-xs shadow-sm",
    data.kind === "series" && "w-[220px]",
    data.dimmed && "opacity-50",
    statusClass
  )}
  data-testid={`branch-canvas-node-${data.id}`}
>
  <span class="truncate font-mono">{data.label}</span>
  {#if data.kind === "migration" && data.version}
    <span class="truncate text-[10px] text-text-secondary">{data.version}</span>
  {:else if data.kind === "series"}
    <span class="flex"><StatusBadge kind="series" value={data.status} /></span>
  {/if}
</button>
<Handle type="source" position={Position.Right} class="!opacity-0" isConnectable={false} />
