<!-- src/lib/components/monitoring/StatusBadge.svelte -->
<script lang="ts" module>
  import type { MonitoringHealthStatus } from "#lib/api/types.ts";

  /** Single source of truth for status -> color mapping across monitoring UI. */
  export function statusColor(status: MonitoringHealthStatus): string {
    switch (status) {
      case "healthy":
        return "var(--chart-healthy)";
      case "warning":
        return "var(--chart-warning)";
      case "critical":
        return "var(--chart-critical)";
      default:
        return "var(--chart-unknown)";
    }
  }

  function statusSubtle(status: MonitoringHealthStatus): string {
    switch (status) {
      case "healthy":
        return "var(--success-subtle)";
      case "warning":
        return "var(--warning-subtle)";
      case "critical":
        return "var(--error-subtle)";
      default:
        return "var(--surface-subtle)";
    }
  }

  function statusBorder(status: MonitoringHealthStatus): string {
    switch (status) {
      case "healthy":
        return "var(--success-border)";
      case "warning":
        return "var(--warning-border)";
      case "critical":
        return "var(--error-border)";
      default:
        return "var(--border)";
    }
  }

  export function statusLabel(status: MonitoringHealthStatus): string {
    return status.charAt(0).toUpperCase() + status.slice(1);
  }
</script>

<script lang="ts">
  import { Badge } from "#lib/components/ui/badge/index.ts";

  interface Props {
    status: MonitoringHealthStatus;
    size?: "sm" | "md";
    label?: string;
  }

  let { status, size = "md", label }: Props = $props();
</script>

<Badge
  variant="outline"
  class="status-badge status-badge--{size}"
  style="color: {statusColor(status)}; background: {statusSubtle(status)}; border-color: {statusBorder(status)};"
>
  <span class="status-badge__dot" style="background: {statusColor(status)};"></span>
  {label ?? statusLabel(status)}
</Badge>

<style>
  :global(.status-badge) {
    font-weight: 600;
    letter-spacing: 0.01em;
  }
  :global(.status-badge--sm) {
    height: 1.125rem;
    font-size: 0.625rem;
    padding-inline: 6px;
  }
  .status-badge__dot {
    display: inline-block;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }
</style>
