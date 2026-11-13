<!-- src/lib/components/charts/HealthRadarChart.svelte -->
<script lang="ts">
  import type { MonitoringCategoryScore } from "#lib/api/types.ts";
  import { statusColor } from "#lib/components/monitoring/StatusBadge.svelte";

  interface Props {
    categories: MonitoringCategoryScore[];
    size?: number;
  }

  let { categories, size = 220 }: Props = $props();

  const center = $derived(size / 2);
  const maxRadius = $derived(size / 2 - 36);
  const rings = [0.25, 0.5, 0.75, 1];

  function pointFor(index: number, count: number, radiusFraction: number) {
    const angle = (Math.PI * 2 * index) / count - Math.PI / 2;
    return {
      x: center + Math.cos(angle) * maxRadius * radiusFraction,
      y: center + Math.sin(angle) * maxRadius * radiusFraction,
    };
  }

  function ringPoints(count: number, radiusFraction: number): string {
    return Array.from({ length: count }, (_, i) => {
      const p = pointFor(i, count, radiusFraction);
      return `${p.x},${p.y}`;
    }).join(" ");
  }

  const gridPoints = $derived(categories.map((_, i) => pointFor(i, categories.length, 1)));

  const seriesPoints = $derived(
    categories.map((c, i) => pointFor(i, categories.length, Math.max(0.04, c.score / 100)))
  );

  const labelPoints = $derived(
    categories.map((c, i) => ({ ...pointFor(i, categories.length, 1.2), category: c.category, status: c.status }))
  );
</script>

<div class="radar" style="width: {size}px; height: {size}px;">
  <svg width={size} height={size} viewBox="0 0 {size} {size}">
    {#each rings as fraction (fraction)}
      <polygon
        points={ringPoints(categories.length, fraction)}
        fill="none"
        stroke="var(--border)"
        stroke-width="1"
      />
    {/each}

    {#each gridPoints as pt, i (i)}
      <line x1={center} y1={center} x2={pt.x} y2={pt.y} stroke="var(--border)" stroke-width="1" />
    {/each}

    <polygon
      points={seriesPoints.map((p) => `${p.x},${p.y}`).join(" ")}
      fill="var(--chart-radar-fill)"
      stroke="var(--chart-radar-stroke)"
      stroke-width="2"
    />

    {#each seriesPoints as pt, i (i)}
      <circle cx={pt.x} cy={pt.y} r="4" fill={statusColor(categories[i].status)} stroke="var(--surface)" stroke-width="1.5" />
    {/each}

    {#each labelPoints as pt (pt.category)}
      <text x={pt.x} y={pt.y} text-anchor="middle" dominant-baseline="middle" class="radar__label">
        {pt.category}
      </text>
    {/each}
  </svg>
</div>

<style>
  .radar {
    margin: 0 auto;
  }
  .radar__label {
    font-size: 0.6875rem;
    font-weight: 500;
    fill: var(--text-secondary);
  }
</style>
