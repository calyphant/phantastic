<script lang="ts">
  import { BarChart, LineChart, ScatterChart } from "layerchart";
  import { describeQueryColumns, type Client, type DescribedColumn } from "#lib/api/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import {
    buildChartSeries,
    evaluateChartEligibility,
    suggestChartKind,
    type ChartKind,
  } from "#lib/domain/query/chart.ts";
  import { m } from "#paraglide/messages.js";

  // Lazily calls `POST /query/{id}/describe` only when mounted (Chart tab open) and relies strictly
  // on backend `DescribedColumn.kind` for axis eligibility (Phase 7 D14). Includes an accessible
  // summary table alongside LayerChart SVG output.
  let {
    client,
    connectionId,
    sql,
    rows,
  }: {
    client: Client;
    connectionId: string;
    sql: string;
    rows: readonly Record<string, unknown>[];
  } = $props();

  const MAX_CHART_POINTS = 500;
  const fieldId = $props.id();

  let status = $state<"idle" | "loading" | "ready" | "error">("idle");
  let error = $state<string | null>(null);
  let columns = $state<DescribedColumn[]>([]);
  let xName = $state<string>("");
  let yName = $state<string>("");
  let chartKind = $state<ChartKind>("bar");
  let lastKey = "";

  $effect(() => {
    const currentSql = sql.trim();
    if (!currentSql) {
      lastKey = "";
      status = "idle";
      columns = [];
      error = null;
      return;
    }
    const key = `${connectionId}\0${currentSql}`;
    if (key === lastKey) return;
    lastKey = key;
    const controller = new AbortController();
    status = "loading";
    error = null;
    describeQueryColumns(client, connectionId, { sql: currentSql }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return;
        if (res.error) {
          status = "error";
          error = res.error;
          return;
        }
        columns = res.columns;
        const elig = evaluateChartEligibility(res.columns);
        if (elig.defaultSelection) {
          xName = elig.defaultSelection.xColumn;
          yName = elig.defaultSelection.yColumn;
          chartKind = elig.defaultSelection.chartKind;
        }
        status = "ready";
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        status = "error";
        error = err instanceof Error ? err.message : m.chart_error();
      });
    return () => {
      controller.abort();
      if (lastKey === key) lastKey = "";
    };
  });

  const eligibility = $derived(evaluateChartEligibility(columns));
  const xCol = $derived(columns.find((c) => c.name === xName));
  const yCol = $derived(columns.find((c) => c.name === yName));
  const series = $derived(xCol && yCol ? buildChartSeries(rows, xCol, yCol) : []);
  const plottedSeries = $derived(
    series.length > MAX_CHART_POINTS ? series.slice(0, MAX_CHART_POINTS) : series
  );
  const chartTruncated = $derived(series.length > MAX_CHART_POINTS);
  const tableTruncated = $derived(series.length > 50);

  function updateAxes(nextX: string, nextY: string) {
    xName = nextX;
    yName = nextY;
    const xc = columns.find((c) => c.name === nextX);
    const yc = columns.find((c) => c.name === nextY);
    if (xc && yc) chartKind = suggestChartKind(xc, yc);
  }
</script>

<div class="grid gap-4" data-slot="chart-tab">
  {#if !sql.trim()}
    <p class="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
      {m.chart_empty_result()}
    </p>
  {:else if status === "loading"}
    <p class="text-sm text-muted-foreground" role="status">{m.chart_loading()}</p>
  {:else if status === "error"}
    <p class="rounded-md border border-destructive p-4 text-sm text-destructive" role="alert">
      {error ?? m.chart_error()}
    </p>
  {:else if !eligibility.eligible}
    <p class="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">
      {eligibility.reason === "no_numeric_column" ? m.chart_no_numeric() : m.chart_insufficient()}
    </p>
  {:else}
    <div class="flex flex-wrap items-end gap-3">
      <div class="grid gap-1">
        <Label for="{fieldId}-kind">{m.chart_type()}</Label>
        <select
          id="{fieldId}-kind"
          class="h-9 rounded-md border bg-background px-2 text-sm"
          bind:value={chartKind}
        >
          <option value="bar">{m.chart_type_bar()}</option>
          <option value="line">{m.chart_type_line()}</option>
          <option value="scatter">{m.chart_type_scatter()}</option>
        </select>
      </div>
      <div class="grid gap-1">
        <Label for="{fieldId}-x">{m.chart_x_axis()}</Label>
        <select
          id="{fieldId}-x"
          class="h-9 rounded-md border bg-background px-2 text-sm"
          value={xName}
          onchange={(e) => updateAxes((e.currentTarget as HTMLSelectElement).value, yName)}
        >
          {#each eligibility.dimensionColumns as col, i (`${col.name}:${i}`)}
            <option value={col.name}>{col.name} ({col.kind})</option>
          {/each}
        </select>
      </div>
      <div class="grid gap-1">
        <Label for="{fieldId}-y">{m.chart_y_axis()}</Label>
        <select
          id="{fieldId}-y"
          class="h-9 rounded-md border bg-background px-2 text-sm"
          value={yName}
          onchange={(e) => updateAxes(xName, (e.currentTarget as HTMLSelectElement).value)}
        >
          {#each eligibility.numericColumns as col, i (`${col.name}:${i}`)}
            <option value={col.name}>{col.name} ({col.kind})</option>
          {/each}
        </select>
      </div>
    </div>

    {#if chartTruncated}
      <p class="text-xs text-muted-foreground" role="status">
        {m.chart_points_capped({ shown: MAX_CHART_POINTS, total: series.length })}
      </p>
    {/if}

    <div class="h-64 w-full rounded-md border p-3">
      {#if chartKind === "line"}
        <LineChart data={plottedSeries} x="xValue" y="yValue" />
      {:else if chartKind === "scatter"}
        <ScatterChart data={plottedSeries} x="xValue" y="yValue" />
      {:else}
        <BarChart data={plottedSeries} x="xValue" y="yValue" />
      {/if}
    </div>

    <details class="rounded-md border p-2 text-xs">
      <summary class="cursor-pointer font-medium">{m.chart_data_table()}</summary>
      {#if tableTruncated}
        <p class="mt-2 text-muted-foreground" role="status">
          {m.chart_table_capped({ shown: 50, total: series.length })}
        </p>
      {/if}
      <table class="mt-2 w-full text-left">
        <thead class="border-b">
          <tr>
            <th class="px-2 py-1">{xName}</th>
            <th class="px-2 py-1 text-right">{yName}</th>
          </tr>
        </thead>
        <tbody>
          {#each series.slice(0, 50) as point, i (i)}
            <tr class="border-b last:border-b-0">
              <td class="px-2 py-1">{point.xLabel}</td>
              <td class="px-2 py-1 text-right font-mono">{point.yValue}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </details>
  {/if}
</div>
