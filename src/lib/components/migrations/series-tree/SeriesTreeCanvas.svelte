<script lang="ts">
  import { untrack } from "svelte";
  import type { MigrationSeriesResponse, MigrationSeriesStatus } from "$lib/api/types";
  import type { SeriesTreeCanvasState } from "$lib/stores/migrations/series-tree-canvas-state.svelte";
  import { layoutSeriesTree, type PositionedEdge, type PositionedNode } from "./layout";
  import SeriesTreeLegend from "./SeriesTreeLegend.svelte";
  import SeriesTreeFilters from "./SeriesTreeFilters.svelte";

  /**
   * Phase 2 canvas — SVG viewport with pan / wheel-zoom / fit-to-view, hover
   * tooltip, and topology-preserving filter dim. Selection is still delegated
   * to the injected `onSelect` callback (page routes it to `seriesState`);
   * Phase 3 adds keyboard nav, orientation swap, and a popover.
   *
   * The viewport is a single `<g class="viewport" transform="matrix(...)">`
   * so pan/zoom composites cheaply and no per-node re-layout runs on view
   * changes. Filtering paints matching nodes fully and non-matching nodes at
   * ~0.25 opacity with pointer-events off — hiding them would leave dangling
   * edges mid-tree.
   */
  interface Props {
    items: readonly MigrationSeriesResponse[];
    activeSeriesId: string | null;
    selectedSeriesId: string | null;
    canvasState: SeriesTreeCanvasState;
    onSelect: (id: string | null) => void;
  }

  let { items, activeSeriesId, selectedSeriesId, canvasState, onSelect }: Props = $props();

  const ZOOM_STEP = 1.1;

  const layout = $derived(layoutSeriesTree(items, { orientation: "TB" }));

  // Feed layout bounds into the canvas state so fitToView + viewport clamping
  // have something to constrain against. Untracked write inside $effect
  // prevents feedback (the state doesn't drive layout, only reads from it).
  $effect(() => {
    const bounds = layout.nodes.length === 0 ? null : layout.bounds;
    untrack(() => canvasState.setBounds(bounds));
  });

  const filters = $derived(canvasState.snapshot.filters);
  const viewport = $derived(canvasState.snapshot.viewport);

  // Match set — computed once per (items, filters) change and reused for
  // dim classes and the "N of M" count in the filter chip row.
  const matchedIds = $derived.by(() => {
    // Plain Set: the derived value is treated as immutable (rebuilt whole
    // on every (items, filters) change), so SvelteSet's per-key tracking
    // would add overhead the immutable-projection pattern doesn't need.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const out = new Set<string>();
    for (const s of items) {
      if (canvasState.matchesFilter(s)) out.add(s.id);
    }
    return out;
  });

  const matchedCount = $derived(matchedIds.size);
  const totalCount = $derived(items.length);

  // Container size observer — the viewport matrix works in container pixels,
  // so a resize needs to feed the state so clamping + fit stay correct.
  let containerEl: HTMLDivElement | null = $state(null);
  let resizeObserver: ResizeObserver | null = null;

  $effect(() => {
    if (!containerEl) return;
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        untrack(() => canvasState.setSize({ width, height }));
      }
    });
    resizeObserver.observe(containerEl);
    return () => {
      resizeObserver?.disconnect();
      resizeObserver = null;
    };
  });

  // Auto-fit on first render once size + bounds are both known and the user
  // hasn't panned or zoomed yet (viewport still at defaults). Subsequent
  // renders leave the viewport alone so restore-from-storage sticks.
  let didInitialFit = false;
  $effect(() => {
    if (didInitialFit) return;
    if (canvasState.snapshot.size.width <= 0) return;
    if (layout.nodes.length === 0) return;
    const vp = canvasState.snapshot.viewport;
    const isDefault = vp.scale === 1 && vp.tx === 0 && vp.ty === 0;
    if (!isDefault) {
      didInitialFit = true;
      return;
    }
    untrack(() => {
      canvasState.fitToView();
      didInitialFit = true;
    });
  });

  // ── Pan (pointer drag on background) ──────────────────────────────────────

  // $state so the class:panning binding in the template reacts to drag start/end.
  let panPointerId: number | null = $state(null);
  let lastPan = { x: 0, y: 0 };

  function handleBackgroundPointerDown(e: PointerEvent): void {
    // Only initiate pan for primary button and when the target is the
    // background — clicks on nodes/buttons must not steal the drag.
    if (e.button !== 0) return;
    if ((e.target as SVGElement).closest("[data-node]")) return;
    panPointerId = e.pointerId;
    lastPan = { x: e.clientX, y: e.clientY };
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    // Prevent text-selection while dragging.
    e.preventDefault();
  }

  function handlePointerMove(e: PointerEvent): void {
    if (panPointerId !== e.pointerId) return;
    const dx = e.clientX - lastPan.x;
    const dy = e.clientY - lastPan.y;
    lastPan = { x: e.clientX, y: e.clientY };
    canvasState.pan(dx, dy);
  }

  function handlePointerUp(e: PointerEvent): void {
    if (panPointerId !== e.pointerId) return;
    (e.currentTarget as SVGSVGElement).releasePointerCapture(e.pointerId);
    panPointerId = null;
  }

  // ── Wheel-zoom, cursor-anchored ───────────────────────────────────────────

  function handleWheel(e: WheelEvent): void {
    // Consume all wheel events so the outer page doesn't scroll while the
    // user is zooming inside the canvas. The container is `overflow: hidden`
    // so there's nothing to scroll anyway.
    e.preventDefault();
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const ax = e.clientX - rect.left;
    const ay = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
    canvasState.zoomAt(factor, ax, ay);
  }

  // ── Hover tooltip ────────────────────────────────────────────────────────

  function handleNodeEnter(e: PointerEvent, node: PositionedNode): void {
    if (node.isExternalBase || !node.series) return;
    const rect = containerEl?.getBoundingClientRect();
    if (!rect) return;
    canvasState.setHover({
      seriesId: node.id,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }

  function handleNodeMove(e: PointerEvent, node: PositionedNode): void {
    if (node.isExternalBase) return;
    if (canvasState.snapshot.hover.seriesId !== node.id) return;
    const rect = containerEl?.getBoundingClientRect();
    if (!rect) return;
    canvasState.setHover({
      seriesId: node.id,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }

  function handleNodeLeave(node: PositionedNode): void {
    if (canvasState.snapshot.hover.seriesId === node.id) canvasState.clearHover();
  }

  const hoveredSeries = $derived.by(() => {
    const id = canvasState.snapshot.hover.seriesId;
    if (!id) return null;
    return items.find((s) => s.id === id) ?? null;
  });

  // ── Paint helpers ────────────────────────────────────────────────────────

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

  function isDim(node: PositionedNode): boolean {
    if (node.isExternalBase) return false;
    return matchedIds.size !== items.length && !matchedIds.has(node.id);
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

  function statusFilterHandler(status: MigrationSeriesStatus): void {
    canvasState.toggleStatus(status);
  }

  const viewportTransform = $derived(
    `matrix(${viewport.scale} 0 0 ${viewport.scale} ${viewport.tx} ${viewport.ty})`
  );
</script>

<div class="ser-tree">
  <div class="ser-tree__toolbar">
    <SeriesTreeFilters
      {filters}
      {matchedCount}
      {totalCount}
      onToggleStatus={statusFilterHandler}
      onSetHasPending={(v) => canvasState.setHasPending(v)}
      onSetHasFailed={(v) => canvasState.setHasFailed(v)}
      onSetSearch={(t) => canvasState.setSearch(t)}
      onClear={() => canvasState.clearFilters()}
    />
    <div class="ser-tree__viewport-actions">
      <button
        type="button"
        class="ser-tree__vp-btn"
        title="Fit to view"
        aria-label="Fit tree to view"
        onclick={() => canvasState.fitToView()}
      >
        Fit
      </button>
      <button
        type="button"
        class="ser-tree__vp-btn"
        title="Reset zoom to 100%"
        aria-label="Reset zoom"
        onclick={() => canvasState.resetZoom()}
      >
        1:1
      </button>
      <span class="ser-tree__vp-scale" aria-label="Zoom level">
        {Math.round(viewport.scale * 100)}%
      </span>
    </div>
  </div>

  <div class="ser-tree__hud">
    <SeriesTreeLegend />
    {#if layout.droppedCycleEdges.length > 0}
      <span class="ser-tree__warning" role="status">
        {layout.droppedCycleEdges.length} series edge(s) dropped as cyclic.
      </span>
    {/if}
  </div>

  <div
    class="ser-tree__viewport"
    bind:this={containerEl}
    class:ser-tree__viewport--panning={panPointerId !== null}
  >
    <svg
      class="ser-tree__svg"
      width="100%"
      height="100%"
      role="tree"
      aria-label="Migration series tree"
      tabindex={-1}
      onpointerdown={handleBackgroundPointerDown}
      onpointermove={handlePointerMove}
      onpointerup={handlePointerUp}
      onpointercancel={handlePointerUp}
      onwheel={handleWheel}
    >
      <g class="ser-tree__viewport-g" transform={viewportTransform}>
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
            {@const dim = isDim(node)}
            <g
              class="ser-tree__node {nodeStatusClass(node)}"
              class:ser-tree__node--selected={selected}
              class:ser-tree__node--active={active}
              class:ser-tree__node--dim={dim}
              data-node="true"
              transform="translate({node.x} {node.y})"
              role="treeitem"
              aria-label={label}
              aria-selected={selected}
              tabindex={node.isExternalBase || dim ? -1 : 0}
              onclick={() => handleNodeClick(node)}
              onpointerenter={(e) => handleNodeEnter(e, node)}
              onpointermove={(e) => handleNodeMove(e, node)}
              onpointerleave={() => handleNodeLeave(node)}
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
      </g>
    </svg>

    {#if hoveredSeries}
      {@const s = hoveredSeries}
      {@const hover = canvasState.snapshot.hover}
      <div
        class="ser-tree__tooltip"
        role="tooltip"
        style:left="{hover.x + 12}px"
        style:top="{hover.y + 12}px"
      >
        <strong>{s.name}</strong>
        <span class="ser-tree__tooltip-status" data-status={s.status}>{s.status}</span>
        <div class="ser-tree__tooltip-counts">
          {s.pending_count} pending · {s.applied_count} applied{s.failed_count > 0
            ? ` · ${s.failed_count} failed`
            : ""}
        </div>
      </div>
    {/if}

    {#if layout.nodes.length === 0}
      <div class="ser-tree__empty">
        {#if items.length === 0}
          <h2>No series yet</h2>
          <p>Every connection starts with an implicit main branch. Create a series to fan out.</p>
        {:else}
          <h2>No series match filters</h2>
          <p>
            Clear a filter to widen the results.
            <button
              type="button"
              class="ser-tree__empty-link"
              onclick={() => canvasState.clearFilters()}>Clear filters</button
            >
          </p>
        {/if}
      </div>
    {:else if matchedCount === 0}
      <div class="ser-tree__empty ser-tree__empty--overlay">
        <p>
          No series match filters.
          <button
            type="button"
            class="ser-tree__empty-link"
            onclick={() => canvasState.clearFilters()}>Clear filters</button
          >
        </p>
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
    padding: 0.5rem;
    display: grid;
    gap: 0.5rem;
    min-height: 480px;
  }

  .ser-tree__toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0 0.25rem;
  }

  .ser-tree__viewport-actions {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }

  .ser-tree__vp-btn {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 2px 8px;
    font-size: 0.6875rem;
    border-radius: 6px;
    cursor: pointer;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }

  .ser-tree__vp-btn:hover {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .ser-tree__vp-scale {
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    min-width: 3rem;
    text-align: right;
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

  .ser-tree__viewport {
    position: relative;
    overflow: hidden;
    border-radius: 8px;
    background: var(--bg);
    background-image: radial-gradient(
      color-mix(in oklab, var(--text-muted) 12%, transparent) 1px,
      transparent 1px
    );
    background-size: 24px 24px;
    min-height: 400px;
    touch-action: none;
  }

  .ser-tree__viewport--panning {
    cursor: grabbing;
  }

  .ser-tree__svg {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
  }

  .ser-tree__viewport--panning .ser-tree__svg {
    cursor: grabbing;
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
    transition: opacity 120ms ease;
  }

  .ser-tree__node--dim {
    opacity: 0.25;
    pointer-events: none;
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

  .ser-tree__tooltip {
    position: absolute;
    z-index: 5;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-md);
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 0.75rem;
    max-width: 260px;
    display: grid;
    gap: 3px;
    pointer-events: none;
  }

  .ser-tree__tooltip strong {
    color: var(--text-primary);
    font-weight: 600;
  }

  .ser-tree__tooltip-status {
    display: inline-block;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    justify-self: start;
  }

  .ser-tree__tooltip-status[data-status="active"] {
    color: var(--series-active);
    border-color: var(--series-active);
  }

  .ser-tree__tooltip-counts {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .ser-tree__empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    color: var(--text-secondary);
    padding: 2rem;
    pointer-events: none;
  }

  .ser-tree__empty--overlay {
    background: color-mix(in oklab, var(--surface) 70%, transparent);
    backdrop-filter: blur(2px);
  }

  .ser-tree__empty h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
    color: var(--text-primary);
  }

  .ser-tree__empty-link {
    background: none;
    border: none;
    color: var(--brand);
    cursor: pointer;
    text-decoration: underline;
    font: inherit;
    padding: 0 0 0 0.25rem;
    pointer-events: auto;
  }
</style>
