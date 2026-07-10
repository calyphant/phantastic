<!-- src/lib/components/monitoring/MonitoringNav.svelte -->
<script lang="ts">
  import GaugeIcon from "@lucide/svelte/icons/gauge";
  import SearchIcon from "@lucide/svelte/icons/search";
  import DatabaseIcon from "@lucide/svelte/icons/database";
  import WrenchIcon from "@lucide/svelte/icons/wrench";
  import GitBranchIcon from "@lucide/svelte/icons/git-branch";
  import SparklesIcon from "@lucide/svelte/icons/sparkles";
  import HistoryIcon from "@lucide/svelte/icons/history";

  interface Props {
    slug: string;
    connId: string;
    currentPath: string;
  }

  let { slug, connId, currentPath }: Props = $props();

  const base = $derived(`/w/${slug}/connections/${connId}/monitoring`);

  const items = $derived([
    { href: base, label: "Overview", icon: GaugeIcon },
    { href: `${base}/queries`, label: "Queries", icon: SearchIcon },
    { href: `${base}/storage`, label: "Storage", icon: DatabaseIcon },
    { href: `${base}/maintenance`, label: "Maintenance", icon: WrenchIcon },
    { href: `${base}/replication`, label: "Replication", icon: GitBranchIcon },
    { href: `${base}/recommendations`, label: "Recommendations", icon: SparklesIcon },
    { href: `${base}/history`, label: "History", icon: HistoryIcon },
  ]);

  function isActive(href: string): boolean {
    return href === base ? currentPath === base : currentPath.startsWith(href);
  }
</script>

<nav class="mon-nav" aria-label="Monitoring sections">
  {#each items as item (item.href)}
    <a href={item.href} class="mon-nav__item" class:mon-nav__item--active={isActive(item.href)}>
      <item.icon size={14} />
      {item.label}
    </a>
  {/each}
</nav>

<style>
  .mon-nav {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 3px;
    border-radius: var(--radius-lg);
    background: var(--surface-subtle);
    overflow-x: auto;
    width: fit-content;
    max-width: 100%;
  }

  .mon-nav__item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 6px 12px;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    white-space: nowrap;
    transition:
      background-color var(--duration-fast) var(--ease-out),
      color var(--duration-fast) var(--ease-out);
  }

  .mon-nav__item:hover {
    color: var(--text-primary);
    text-decoration: none;
  }

  .mon-nav__item--active {
    background: var(--surface);
    color: var(--brand);
    box-shadow: var(--shadow-xs);
  }

  .mon-nav__item--active:hover {
    color: var(--brand);
  }

  @media (max-width: 768px) {
    .mon-nav {
      width: 100%;
    }
  }
</style>
