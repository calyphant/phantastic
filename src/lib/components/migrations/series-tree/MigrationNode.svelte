<script lang="ts">
  import type { PositionedMigrationNode } from "./lane-layout";

  /**
   * One migration node in the series tree canvas. Migration-per-node,
   * paint bound to `execution_status` per `migrations-frontend-guide.md`
   * §2 ("execution_status is the single source of truth"). Exhaustive
   * `switch` over the union — a new backend status without a case
   * produces a compile error at build time.
   */
  interface Props {
    node: PositionedMigrationNode;
    selected: boolean;
    dim: boolean;
    onSelect: () => void;
    onOpen: () => void;
    onEnter: (e: PointerEvent) => void;
    onMove: (e: PointerEvent) => void;
    onLeave: () => void;
  }

  let { node, selected, dim, onSelect, onOpen, onEnter, onMove, onLeave }: Props = $props();

  function statusClass(): string {
    switch (node.status) {
      case "pending":
        return "mig-node--pending";
      case "applied":
        return "mig-node--applied";
      case "failed":
        return "mig-node--failed";
      case "skipped":
        return "mig-node--skipped";
      case "superseded":
        return "mig-node--superseded";
    }
  }

  function ariaLabel(): string {
    const suffix = node.error ? ` · ${node.error}` : "";
    return `${node.label} · ${node.version} · ${node.status}${suffix}`;
  }

  function handleKey(e: KeyboardEvent): void {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      onSelect();
    } else if (e.key === "Enter" && e.shiftKey) {
      e.preventDefault();
      onOpen();
    }
  }
</script>

<g
  class="mig-node {statusClass()}"
  class:mig-node--selected={selected}
  class:mig-node--dim={dim}
  class:mig-node--conflict={node.hasConflict}
  data-node="true"
  data-migration-id={node.migrationId}
  transform="translate({node.x} {node.y})"
  role="treeitem"
  aria-label={ariaLabel()}
  aria-selected={selected}
  aria-hidden={dim ? "true" : undefined}
  tabindex={dim ? -1 : 0}
  onclick={onSelect}
  ondblclick={onOpen}
  onpointerenter={onEnter}
  onpointermove={onMove}
  onpointerleave={onLeave}
  onkeydown={handleKey}
>
  <rect
    class="mig-node__rect"
    x={-node.w / 2}
    y={-node.h / 2}
    width={node.w}
    height={node.h}
    rx="8"
    ry="8"
  />
  {#if selected}
    <rect
      class="mig-node__ring"
      x={-node.w / 2 - 3}
      y={-node.h / 2 - 3}
      width={node.w + 6}
      height={node.h + 6}
      rx="10"
      ry="10"
      fill="none"
    />
  {/if}

  {#if node.status === "applied"}
    <path
      class="mig-node__glyph"
      transform="translate({-node.w / 2 + 10} {-node.h / 2 + 10})"
      d="M0 5 L4 9 L11 1"
      fill="none"
    />
  {:else if node.status === "failed"}
    <g class="mig-node__glyph" transform="translate({-node.w / 2 + 10} {-node.h / 2 + 10})">
      <circle r="6" cx="5" cy="5" fill="none" />
      <path d="M5 2 L5 6 M5 8 L5 8.5" />
    </g>
  {/if}

  {#if node.hasConflict}
    <circle
      class="mig-node__conflict-dot"
      cx={node.w / 2 - 8}
      cy={-node.h / 2 + 8}
      r="4"
    />
  {/if}

  <text
    class="mig-node__version"
    x={-node.w / 2 + 12}
    y={0}
    dominant-baseline="middle"
  >
    {node.version}
  </text>
  <text
    class="mig-node__label"
    x={-node.w / 2 + 12}
    y={node.h / 2 - 8}
    dominant-baseline="middle"
  >
    {node.label}
  </text>
</g>

<style>
  .mig-node {
    cursor: pointer;
    outline: none;
    transition: opacity 120ms ease;
  }

  .mig-node--dim {
    opacity: 0.28;
    pointer-events: none;
  }

  .mig-node__rect {
    fill: var(--surface);
    stroke: var(--border);
    stroke-width: 1;
    transition:
      fill 120ms ease,
      stroke 120ms ease;
  }

  .mig-node:hover .mig-node__rect {
    stroke: var(--border-strong);
  }

  .mig-node:focus-visible .mig-node__rect {
    stroke: var(--brand);
    stroke-width: 2;
  }

  .mig-node__version {
    fill: var(--text-primary);
    font-size: 12px;
    font-weight: 600;
    font-family:
      "JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }

  .mig-node__label {
    fill: var(--text-secondary);
    font-size: 10px;
    pointer-events: none;
    text-overflow: ellipsis;
    overflow: hidden;
  }

  .mig-node__glyph {
    stroke: var(--text-primary);
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
    pointer-events: none;
  }

  .mig-node__conflict-dot {
    fill: var(--series-error, #d64545);
    stroke: var(--surface);
    stroke-width: 1;
    pointer-events: none;
  }

  .mig-node__ring {
    stroke: var(--brand);
    stroke-width: 2;
    opacity: 0.7;
  }

  /* Status paints — exhaustive per MigrationExecutionStatus. */

  .mig-node--pending .mig-node__rect {
    stroke: var(--border-strong);
    stroke-dasharray: 4 3;
    fill: var(--surface);
  }

  .mig-node--applied .mig-node__rect {
    stroke: color-mix(in oklab, var(--series-active) 60%, var(--border-strong));
    fill: color-mix(in oklab, var(--series-active) 4%, var(--surface));
  }

  .mig-node--failed .mig-node__rect {
    stroke: var(--series-error, #d64545);
    fill: color-mix(in oklab, var(--series-error, #d64545) 6%, var(--surface));
  }

  .mig-node--failed .mig-node__version,
  .mig-node--failed .mig-node__glyph {
    fill: var(--series-error, #d64545);
    stroke: var(--series-error, #d64545);
  }

  .mig-node--skipped .mig-node__rect {
    stroke: var(--border);
    fill: var(--surface-subtle, var(--surface));
    opacity: 0.85;
  }

  .mig-node--skipped .mig-node__version,
  .mig-node--skipped .mig-node__label {
    fill: var(--text-muted);
    text-decoration: line-through;
  }

  .mig-node--superseded .mig-node__rect {
    stroke: var(--border);
    stroke-dasharray: 2 3;
    fill: var(--surface-subtle, var(--surface));
    opacity: 0.7;
  }

  .mig-node--superseded .mig-node__version,
  .mig-node--superseded .mig-node__label {
    fill: var(--text-muted);
  }

  @media (prefers-reduced-motion: reduce) {
    .mig-node,
    .mig-node__rect {
      transition: none !important;
    }
  }
</style>
