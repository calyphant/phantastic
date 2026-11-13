<script lang="ts">
  import type { PositionedLaneHeader } from "./lane-layout";

  /**
   * One series lane header + colored band. Lane band sits behind the
   * migration nodes; the header is a small pill above the band with the
   * series name and an "Active" or "Archived" chip.
   */
  interface Props {
    header: PositionedLaneHeader;
    selected: boolean;
    onSelect: () => void;
  }

  let { header, selected, onSelect }: Props = $props();

  function bandClass(): string {
    if (header.isActive) return "ser-lane__band ser-lane__band--active";
    switch (header.status) {
      case "active":
        return "ser-lane__band";
      case "archived":
        return "ser-lane__band ser-lane__band--archived";
      case "merged":
        return "ser-lane__band ser-lane__band--merged";
      case "abandoned":
        return "ser-lane__band ser-lane__band--abandoned";
      default:
        // Unknown backend-added status: keep the lane visible with the
        // neutral band paint. Domain layer surfaces the anomaly.
        return "ser-lane__band";
    }
  }

  function chipLabel(): string | null {
    if (header.isActive) return "Active";
    if (header.status !== "active") return header.status;
    return null;
  }
</script>

<g class="ser-lane" class:ser-lane--selected={selected} data-lane={header.seriesId}>
  <rect
    class={bandClass()}
    x={header.bandX - header.bandW / 2}
    y={header.bandY - header.bandH / 2}
    width={header.bandW}
    height={header.bandH}
    rx="12"
    ry="12"
  />
  <g
    class="ser-lane__header"
    transform="translate({header.x} {header.y})"
    role="button"
    tabindex="0"
    aria-label={`Series ${header.name}`}
    onclick={onSelect}
    onkeydown={(e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onSelect();
      }
    }}
  >
    <rect
      class="ser-lane__header-rect"
      x={-header.w / 2}
      y={-header.h / 2}
      width={header.w}
      height={header.h}
      rx="8"
      ry="8"
    />
    <text
      class="ser-lane__header-name"
      x={0}
      y={0}
      text-anchor="middle"
      dominant-baseline="middle"
    >
      {header.name}
    </text>
    {#if chipLabel()}
      <g class="ser-lane__chip" transform="translate({header.w / 2 - 40} {-header.h / 2 - 6})">
        <rect x="0" y="0" width="40" height="14" rx="7" ry="7" />
        <text x="20" y="7" text-anchor="middle" dominant-baseline="middle">{chipLabel()}</text>
      </g>
    {/if}
  </g>
</g>

<style>
  .ser-lane__band {
    fill: color-mix(in oklab, var(--surface-subtle, var(--surface)) 60%, transparent);
    stroke: transparent;
  }

  .ser-lane__band--active {
    fill: color-mix(in oklab, var(--series-active) 8%, var(--surface));
    stroke: color-mix(in oklab, var(--series-active) 25%, transparent);
    stroke-width: 1;
  }

  .ser-lane__band--archived {
    fill: color-mix(in oklab, var(--series-archived) 6%, var(--surface));
    opacity: 0.75;
  }

  .ser-lane__band--merged {
    fill: color-mix(in oklab, var(--series-merged) 6%, var(--surface));
    opacity: 0.75;
  }

  .ser-lane__band--abandoned {
    fill: color-mix(in oklab, var(--series-abandoned) 4%, var(--surface));
    opacity: 0.6;
    stroke: var(--series-abandoned);
    stroke-dasharray: 4 4;
  }

  .ser-lane__header {
    cursor: pointer;
    outline: none;
  }

  .ser-lane__header-rect {
    fill: var(--surface);
    stroke: var(--border);
    stroke-width: 1;
  }

  .ser-lane--selected .ser-lane__header-rect {
    stroke: var(--brand);
    stroke-width: 2;
  }

  .ser-lane__header:focus-visible .ser-lane__header-rect {
    stroke: var(--brand);
    stroke-width: 2;
  }

  .ser-lane__header-name {
    fill: var(--text-primary);
    font-size: 13px;
    font-weight: 600;
    letter-spacing: -0.01em;
    pointer-events: none;
  }

  .ser-lane__chip rect {
    fill: var(--surface-subtle, var(--surface));
    stroke: var(--border);
    stroke-width: 1;
  }

  .ser-lane__chip text {
    fill: var(--text-muted);
    font-size: 9px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    pointer-events: none;
  }
</style>
