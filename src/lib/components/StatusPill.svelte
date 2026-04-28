<!--
  StatusPill: renders a connection status badge with appropriate color.
  Usage: <StatusPill status="active" />
-->
<script lang="ts">
  import type { ConnectionStatus } from '$lib/api/types';

  let { status }: { status: ConnectionStatus } = $props();

  const labels: Record<ConnectionStatus, string> = {
    active: 'Active',
    sleeping: 'Sleeping',
    unreachable: 'Unreachable',
    degraded: 'Degraded',
  };
</script>

<span class="status-pill status-{status}">
  <span class="status-dot" aria-hidden="true"></span>
  {labels[status]}
</span>

<style>
  .status-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 999px;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }
  .status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .status-active { background: rgba(34, 197, 94, 0.12); color: #22c55e; }
  .status-active .status-dot { background: #22c55e; box-shadow: 0 0 4px #22c55e; }

  .status-sleeping { background: rgba(234, 179, 8, 0.12); color: #eab308; }
  .status-sleeping .status-dot { background: #eab308; }

  .status-unreachable { background: rgba(239, 68, 68, 0.12); color: #ef4444; }
  .status-unreachable .status-dot { background: #ef4444; }

  .status-degraded { background: rgba(249, 115, 22, 0.12); color: #f97316; }
  .status-degraded .status-dot { background: #f97316; }
</style>
