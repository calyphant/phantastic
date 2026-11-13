<!-- src/lib/components/charts/QueryChart.svelte -->
<script lang="ts">
  import { Chart, Svg, Axis, Grid, Bars, Area, Circle } from "layerchart";
  import { scaleUtc, scaleLinear, scaleBand } from "d3-scale";
  import type { QueryRow, QueryColumnDescription } from "#lib/api/types.ts";

  export type ChartType = "bar" | "line" | "area" | "scatter";

  export interface ChartSpec {
    type: ChartType;
    x: string;
    y: string;
    group?: string;
  }

  interface Props {
    rows: QueryRow[];
    columns: QueryColumnDescription[];
    spec: ChartSpec;
    height?: number;
  }

  let { rows, columns, spec, height = 320 }: Props = $props();

  const CHART_COLORS = [
    "var(--chart-1)",
    "var(--chart-2)",
    "var(--chart-3)",
    "var(--chart-4)",
    "var(--chart-5)",
  ];

  const xKind = $derived(columns.find((c) => c.name === spec.x)?.kind ?? "categorical");

  // Bind the row's raw x value to a stable `__x` key so temporal columns can be
  // coerced to Date once, up front, instead of re-parsing per mark component.
  const chartData = $derived(
    rows.map(
      (row) =>
        ({
          ...row,
          __x: xKind === "temporal" ? new Date(String(row[spec.x])) : row[spec.x],
        }) as QueryRow & { __x: unknown }
    )
  );

  const groupKey = $derived(spec.group);
  const groups = $derived(
    groupKey ? Array.from(new Set(chartData.map((d) => String(d[groupKey])))).sort() : [null]
  );

  // Undefined (not the full array) when there's a single series, so marks fall
  // back to the <Chart> context's own `data` — the only combination proven to
  // render correctly in this app (see TrendChart.svelte, which never passes an
  // explicit `data` override to its Area/Circle marks).
  function seriesFor(group: string | null): typeof chartData | undefined {
    if (group === null || !groupKey) return undefined;
    return chartData.filter((d) => String(d[groupKey]) === group);
  }

  const xScale = $derived(
    xKind === "temporal" ? scaleUtc() : xKind === "numeric" ? scaleLinear() : scaleBand().padding(0.2)
  );

  function formatX(v: unknown): string {
    if (xKind === "temporal") return (v as Date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    return String(v);
  }
</script>

<div class="query-chart" style="height: {height}px;">
  {#if chartData.length === 0}
    <div class="query-chart__empty">No rows to plot.</div>
  {:else}
    <Chart
      data={chartData}
      x="__x"
      y={spec.y}
      xScale={xScale}
      yScale={scaleLinear()}
      padding={{ left: 44, bottom: 28, top: 12, right: 12 }}
    >
      <Svg>
        <Grid x y class="query-chart__grid" />
        <Axis placement="left" ticks={5} />
        <Axis placement="bottom" format={formatX} />
        {#each groups as group, i (group ?? "__all")}
          {@const color = CHART_COLORS[i % CHART_COLORS.length]}
          {@const data = seriesFor(group)}
          {#if spec.type === "bar"}
            <Bars
              data={data}
              x="__x"
              y={spec.y}
              radius={3}
              fill={color}
              fillOpacity={groups.length > 1 ? 0.65 : 1}
            />
          {:else if spec.type === "line"}
            <Area data={data} x="__x" y1={spec.y} fillOpacity={0} line={{ stroke: color, strokeWidth: 2 }} />
          {:else if spec.type === "area"}
            <Area
              data={data}
              x="__x"
              y1={spec.y}
              fill={color}
              fillOpacity={0.35}
              line={{ stroke: color, strokeWidth: 2 }}
            />
          {:else}
            <Circle data={data} cx="__x" cy={spec.y} r={3.5} fill={color} fillOpacity={0.85} />
          {/if}
        {/each}
      </Svg>
    </Chart>
    {#if groups.length > 1}
      <div class="query-chart__legend">
        {#each groups as group, i (group)}
          <span class="query-chart__legend-item">
            <span class="query-chart__legend-swatch" style="background: {CHART_COLORS[i % CHART_COLORS.length]}"></span>
            {group}
          </span>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<style>
  .query-chart {
    width: 100%;
    display: flex;
    flex-direction: column;
  }

  .query-chart__empty {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 100%;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  :global(.query-chart__grid) {
    stroke: var(--border);
    opacity: 0.6;
  }

  .query-chart__legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    padding: 0.5rem 0.25rem 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .query-chart__legend-item {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
  }

  .query-chart__legend-swatch {
    width: 0.625rem;
    height: 0.625rem;
    border-radius: 2px;
    flex-shrink: 0;
  }
</style>
