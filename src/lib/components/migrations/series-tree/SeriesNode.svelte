<script lang="ts">
  import type { PositionedNode } from "./layout";

  /**
   * A single node in the series tree canvas. Extracted from SeriesTreeCanvas
   * per plan § 3 so paint code stays out of the top-level component. Pure
   * paint + event bubbling — every interaction dispatches via props and the
   * parent owns hover / selection / dim state.
   *
   * External-base stubs render with italic label and dashed outline and are
   * not interactive (tabindex=-1, no click, no hover events).
   */
  interface Props {
    node: PositionedNode;
    label: string;
    /** Second-line "N pending · N applied[ · N failed]"; empty for stubs. */
    counts: string;
    selected: boolean;
    active: boolean;
    dim: boolean;
    onClick: () => void;
    /**
     * Native double-click. Plan § 6.2 uses this to navigate to the timeline
     * scoped to this series. External-base stubs never dispatch it.
     */
    onDoubleClick?: () => void;
    /**
     * Right-click (contextmenu). Plan § 6.1 uses this for "focus subtree" —
     * dim everything outside this node's ancestor+descendant closure.
     * Handler is expected to `preventDefault` if it wants to suppress the
     * browser menu. External-base stubs never dispatch it.
     */
    onContextMenu?: (e: MouseEvent) => void;
    onEnter: (e: PointerEvent) => void;
    onMove: (e: PointerEvent) => void;
    onLeave: () => void;
  }

  let {
    node,
    label,
    counts,
    selected,
    active,
    dim,
    onClick,
    onDoubleClick,
    onContextMenu,
    onEnter,
    onMove,
    onLeave,
  }: Props = $props();

  function statusClass(): string {
    if (node.isExternalBase) return "ser-tree__node--external";
    const status = node.series?.status ?? "active";
    return `ser-tree__node--${status}`;
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (node.isExternalBase) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onClick();
    }
  }
</script>

<g
  class="ser-tree__node {statusClass()}"
  class:ser-tree__node--selected={selected}
  class:ser-tree__node--active={active}
  class:ser-tree__node--dim={dim}
  data-node="true"
  transform="translate({node.x} {node.y})"
  role="treeitem"
  aria-label={label}
  aria-selected={selected}
  aria-hidden={dim ? "true" : undefined}
  tabindex={node.isExternalBase || dim ? -1 : 0}
  onclick={onClick}
  ondblclick={() => {
    if (node.isExternalBase) return;
    onDoubleClick?.();
  }}
  oncontextmenu={(e) => {
    if (node.isExternalBase) return;
    onContextMenu?.(e);
  }}
  onpointerenter={onEnter}
  onpointermove={onMove}
  onpointerleave={onLeave}
  onkeydown={handleKeydown}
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
  <text class="ser-tree__node-title" x="0" y={-4} text-anchor="middle" dominant-baseline="middle">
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

<style>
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

  @media (prefers-reduced-motion: reduce) {
    .ser-tree__node,
    .ser-tree__node-rect {
      transition: none !important;
    }
  }
</style>
