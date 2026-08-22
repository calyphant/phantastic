<script lang="ts">
  import type { MigrationSeriesResponse } from "$lib/api/types";
  import { layoutSeriesTree, type PositionedEdge, type PositionedNode } from "./layout";
  import SeriesTreeLegend from "./SeriesTreeLegend.svelte";

  /**
   * Phase 1 canvas — static SVG viewport, TB orientation, node + edge render
   * only. Click a node → `onSelect(seriesId)`. No pan, no zoom, no keyboard,
   * no popover; those land in Phases 2–3 per plan/migrations/series.md § 10.
   *
   * The `viewBox` is fitted to the layout bounds plus a small margin, so the
   * whole tree is visible on first paint regardless of size. Overflow is
   * hidden inside a scrollable container so a very wide tree doesn't blow
   * out the page width.
   */
  interface Props {
    items: readonly MigrationSeriesResponse[];
    activeSeriesId: string | null;
    selectedSeriesId: string | null;
    onSelect: (id: string | null) => void;
  }

  let { items, activeSeriesId, selectedSeriesId, onSelect }: Props = $props();

  const MARGIN = 24;

  const layout = $derived(layoutSeriesTree(items, { orientation: "TB" }));

  const viewBox = $derived.by(() => {
    const b = layout.bounds;
    if (layout.nodes.length === 0) return "0 0 400 200";
    const w = b.maxX - b.minX + MARGIN * 2;
    const h = b.maxY - b.minY + MARGIN * 2;
    return `${b.minX - MARGIN} ${b.minY - MARGIN} ${w} ${h}`;
  });

  const paintWidth = $derived.by(() => {
    if (layout.nodes.length === 0) return 400;
    return Math.max(400, layout.bounds.maxX - layout.bounds.minX + MARGIN * 2);
  });

  const paintHeight = $derived.by(() => {
    if (layout.nodes.length === 0) return 200;
    return Math.max(200, layout.bounds.maxY - layout.bounds.minY + MARGIN * 2);
  });

  function nodeStatusClass(node: PositionedNode): string {
    if (node.isExternalBase) return "ser-tree__node--external";
    const status = node.series?.status ?? "active";
    return `ser-tree__node--${status}`;
  }

  function isActive(node: PositionedNode): boolean {
    return !node.isExternalBase && node.id === activeSeriesId;
  }

  function isSelected(node: PositionedNode): boolean {
    return !node.isExternalBase && node.id === selectedSeriesId;
  }

  function edgePath(edge: PositionedEdge): string {
    return edge.points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x} ${p.y}`).join(" ");
  }

  function handleNodeClick(node: PositionedNode): void {
    if (node.isExternalBase) return;
    onSelect(node.id);
  }

  function nodeLabel(node: PositionedNode): string {
    if (node.isExternalBase) return "External base";
    return node.series?.name ?? node.id;
  }

  function pendingLabel(node: PositionedNode): string {
    if (node.isExternalBase || !node.series) return "";
    const s = node.series;
    return `${s.pending_count} pending · ${s.applied_count} applied${
      s.failed_count > 0 ? ` · ${s.failed_count} failed` : ""
    }`;
  }
</script>

<div class="ser-tree">
  <div class="ser-tree__hud">
    <SeriesTreeLegend />
    {#if layout.droppedCycleEdges.length > 0}
      <span class="ser-tree__warning" role="status">
        {layout.droppedCycleEdges.length} series edge(s) dropped as cyclic.
      </span>
    {/if}
  </div>

  <div class="ser-tree__scroll">
    <svg
      class="ser-tree__svg"
      {viewBox}
      width={paintWidth}
      height={paintHeight}
      role="tree"
      aria-label="Migration series tree"
    >
      <g class="ser-tree__edges" aria-hidden="true">
        {#each layout.edges as edge (`${edge.sourceId}->${edge.targetId}`)}
          <path
            class="ser-tree__edge"
            class:ser-tree__edge--external={edge.isExternal}
            d={edgePath(edge)}
            fill="none"
          />
        {/each}
      </g>

      <g class="ser-tree__nodes">
        {#each layout.nodes as node (node.id)}
          {@const label = nodeLabel(node)}
          {@const counts = pendingLabel(node)}
          {@const selected = isSelected(node)}
          {@const active = isActive(node)}
          <g
            class="ser-tree__node {nodeStatusClass(node)}"
            class:ser-tree__node--selected={selected}
            class:ser-tree__node--active={active}
            transform="translate({node.x} {node.y})"
            role="treeitem"
            aria-label={label}
            aria-selected={selected}
            tabindex={node.isExternalBase ? -1 : 0}
            onclick={() => handleNodeClick(node)}
            onkeydown={(e) => {
              if (node.isExternalBase) return;
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                handleNodeClick(node);
              }
            }}
          >
            <rect
              class="ser-tree__node-rect"
              x={-node.w / 2}
              y={-node.h / 2}
              width={node.w}
              height={node.h}
              rx="10"
              ry="10"
            />
            {#if active}
              <rect
                class="ser-tree__node-ring"
                x={-node.w / 2 - 4}
                y={-node.h / 2 - 4}
                width={node.w + 8}
                height={node.h + 8}
                rx="12"
                ry="12"
                fill="none"
              />
            {/if}
            <text
              class="ser-tree__node-title"
              x="0"
              y={-4}
              text-anchor="middle"
              dominant-baseline="middle"
            >
              {label}
            </text>
            {#if counts}
              <text
                class="ser-tree__node-counts"
                x="0"
                y={16}
                text-anchor="middle"
                dominant-baseline="middle"
              >
                {counts}
              </text>
            {/if}
          </g>
        {/each}
      </g>
    </svg>

    {#if layout.nodes.length === 0}
      <div class="ser-tree__empty">
        <h2>No series yet</h2>
        <p>Every connection starts with an implicit main branch. Create a series to fan out.</p>
      </div>
    {/if}
  </div>
</div>

<style>
  .ser-tree {
    position: relative;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    min-height: 320px;
    padding: 0.5rem;
    display: grid;
    gap: 0.5rem;
  }

  .ser-tree__hud {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0 0.25rem;
  }

  .ser-tree__warning {
    font-size: 0.6875rem;
    color: var(--warning);
    padding: 2px 8px;
    border: 1px solid var(--warning-border);
    background: color-mix(in oklab, var(--warning) 6%, var(--surface));
    border-radius: 999px;
  }

  .ser-tree__scroll {
    position: relative;
    overflow: auto;
    border-radius: 8px;
    background: var(--bg);
    /* faint dot grid so pan/zoom (Phase 2) has a visible surface */
    background-image: radial-gradient(
      color-mix(in oklab, var(--text-muted) 12%, transparent) 1px,
      transparent 1px
    );
    background-size: 24px 24px;
    min-height: 300px;
  }

  .ser-tree__svg {
    display: block;
    min-width: 100%;
  }

  .ser-tree__edge {
    stroke: var(--border-strong);
    stroke-width: 1.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .ser-tree__edge--external {
    stroke-dasharray: 4 4;
    stroke: var(--text-muted);
    opacity: 0.6;
  }

  .ser-tree__node {
    cursor: pointer;
    outline: none;
  }

  .ser-tree__node-rect {
    fill: var(--surface);
    stroke: var(--border);
    stroke-width: 1;
    transition:
      fill 120ms ease,
      stroke 120ms ease;
  }

  .ser-tree__node:hover .ser-tree__node-rect {
    stroke: var(--border-strong);
  }

  .ser-tree__node:focus-visible .ser-tree__node-rect {
    stroke: var(--brand);
    stroke-width: 2;
  }

  .ser-tree__node-title {
    fill: var(--text-primary);
    font-size: 12px;
    font-weight: 600;
    pointer-events: none;
  }

  .ser-tree__node-counts {
    fill: var(--text-muted);
    font-size: 10px;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }

  .ser-tree__node-ring {
    stroke: var(--series-active);
    stroke-width: 2;
    opacity: 0.6;
  }

  .ser-tree__node--active .ser-tree__node-rect {
    stroke: var(--series-active);
    stroke-width: 1.5;
  }

  .ser-tree__node--archived .ser-tree__node-rect {
    stroke: var(--series-archived);
    fill: color-mix(in oklab, var(--series-archived) 6%, var(--surface));
  }

  .ser-tree__node--archived .ser-tree__node-title,
  .ser-tree__node--merged .ser-tree__node-title,
  .ser-tree__node--abandoned .ser-tree__node-title {
    fill: var(--text-secondary);
  }

  .ser-tree__node--merged .ser-tree__node-rect {
    stroke: var(--series-merged);
    fill: color-mix(in oklab, var(--series-merged) 6%, var(--surface));
  }

  .ser-tree__node--abandoned .ser-tree__node-rect {
    stroke: var(--series-abandoned);
    stroke-dasharray: 4 4;
    fill: transparent;
  }

  .ser-tree__node--external .ser-tree__node-rect {
    fill: transparent;
    stroke: var(--text-muted);
    stroke-dasharray: 2 3;
  }

  .ser-tree__node--external .ser-tree__node-title {
    fill: var(--text-muted);
    font-style: italic;
    font-weight: 500;
  }

  .ser-tree__node--selected .ser-tree__node-rect {
    stroke: var(--brand);
    stroke-width: 2;
    filter: drop-shadow(0 2px 6px color-mix(in oklab, var(--brand) 25%, transparent));
  }

  .ser-tree__empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    color: var(--text-secondary);
    padding: 2rem;
  }

  .ser-tree__empty h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
    color: var(--text-primary);
  }
</style>
