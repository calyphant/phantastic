<!-- src/lib/components/charts/GaugeChart.svelte -->
<script lang="ts">
  import { Chart, Svg, Arc, Text } from "layerchart";
  import { scaleLinear } from "d3-scale";
  import type { MonitoringHealthStatus } from "#lib/api/types.ts";
  import { statusColor } from "#lib/components/monitoring/StatusBadge.svelte";

  interface Props {
    value: number;
    label: string;
    status?: MonitoringHealthStatus;
    size?: number;
    displayValue?: string;
  }

  let { value, label, status = "healthy", size = 140, displayValue }: Props = $props();

  const color = $derived(statusColor(status));
  const clamped = $derived(Math.max(0, Math.min(100, value)));
</script>

<div class="gauge" style="width: {size}px;">
  <Chart data={[{ value: clamped }]} x="value" xDomain={[0, 100]} xScale={scaleLinear()}>
    <Svg center width={size} height={size}>
      <Arc
        value={clamped}
        domain={[0, 100]}
        range={[-120, 120]}
        innerRadius={size / 2 - 14}
        outerRadius={size / 2}
        cornerRadius={4}
        track={{ fill: "none", stroke: "var(--chart-track)", strokeWidth: 10 }}
        fill="none"
        stroke={color}
        strokeWidth={10}
      />
      <Text
        value={displayValue ?? `${clamped.toFixed(0)}%`}
        textAnchor="middle"
        verticalAnchor="middle"
        class="gauge__value"
      />
    </Svg>
  </Chart>
  <p class="gauge__label">{label}</p>
</div>

<style>
  .gauge {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-2);
  }

  :global(.gauge__value) {
    font-family: var(--font-mono);
    font-size: 1.125rem;
    font-weight: 700;
    fill: var(--text-primary);
  }

  .gauge__label {
    font-size: 0.75rem;
    color: var(--text-secondary);
    text-align: center;
    margin: 0;
  }
</style>
