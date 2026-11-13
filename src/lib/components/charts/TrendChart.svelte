<!-- src/lib/components/charts/TrendChart.svelte -->
<script lang="ts">
  import { Chart, Svg, Axis, Area, Grid, Circle } from "layerchart";
  import { scaleUtc, scaleLinear } from "d3-scale";
  import type { MonitoringTrendPoint } from "#lib/api/types.ts";
  import { statusColor } from "#lib/components/monitoring/StatusBadge.svelte";

  interface Props {
    points: MonitoringTrendPoint[];
    hours: number;
    height?: number;
  }

  let { points, hours, height = 220 }: Props = $props();

  const chartData = $derived(points.map((p) => ({ ...p, date: new Date(p.t) })));

  function formatTime(d: Date): string {
    return hours > 48
      ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
      : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  }
</script>

<div class="trend" style="height: {height}px;">
  {#if chartData.length < 2}
    <div class="trend__empty">Not enough history yet to plot a trend.</div>
  {:else}
    <Chart
      data={chartData}
      x="date"
      y="score"
      xScale={scaleUtc()}
      yScale={scaleLinear()}
      yDomain={[0, 100]}
      padding={{ left: 32, bottom: 24, top: 8, right: 8 }}
    >
      <Svg>
        <Grid x y class="trend__grid" />
        <Axis placement="left" ticks={4} format={(v: number) => `${v}`} />
        <Axis placement="bottom" format={(v: Date) => formatTime(v)} />
        <Area
          line={{ stroke: "var(--chart-trend-line)", strokeWidth: 2 }}
          fill="var(--chart-radar-fill)"
          fillOpacity={0.5}
        />
        <Circle
          cx="date"
          cy="score"
          r={3}
          fill={(d: (typeof chartData)[number]) => statusColor(d.status)}
          stroke="var(--surface)"
          strokeWidth={1}
        />
      </Svg>
    </Chart>
  {/if}
</div>

<style>
  .trend {
    width: 100%;
  }
  .trend__empty {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }
  :global(.trend__grid) {
    stroke: var(--border);
    opacity: 0.6;
  }
</style>
