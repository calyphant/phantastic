<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/monitoring/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import type { Snippet } from "svelte";
  import MonitoringNav from "$lib/components/monitoring/MonitoringNav.svelte";
  import GaugeIcon from "@lucide/svelte/icons/gauge";

  let { children }: { children: Snippet } = $props();

  const slug = $derived($page.params.workspaceSlug ?? "");
  const connId = $derived($page.params.connectionId ?? "");
  const currentPath = $derived($page.url.pathname);
</script>

<div class="mon-layout">
  <div class="mon-header">
    <div class="mon-header__left">
      <div class="mon-header__icon">
        <GaugeIcon size={18} />
      </div>
      <div>
        <h1 class="mon-header__title">Monitoring</h1>
        <p class="mon-header__sub">Health, performance, and storage for this connection</p>
      </div>
    </div>
  </div>

  <div class="mon-nav-wrap">
    <MonitoringNav {slug} {connId} {currentPath} />
  </div>

  <div class="mon-content">
    {@render children()}
  </div>
</div>

<style>
  .mon-layout {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-6) var(--space-8);
    max-width: 1200px;
    margin: 0 auto;
  }

  .mon-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
  }

  .mon-header__left {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }

  .mon-header__icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: var(--radius-lg);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    color: var(--brand);
    flex-shrink: 0;
  }

  .mon-header__title {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.01em;
  }

  .mon-header__sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 2px 0 0;
  }

  .mon-nav-wrap {
    overflow-x: auto;
  }

  .mon-content {
    min-width: 0;
  }

  @media (max-width: 768px) {
    .mon-layout {
      padding: var(--space-4) var(--space-4) var(--space-8);
    }
  }
</style>
