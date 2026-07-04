<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import type { Snippet } from "svelte";

  let { children }: { children: Snippet } = $props();

  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const currentPath = $derived($page.url.pathname);
  const base = $derived(`/w/${slug}/connections/${connId}/migrations`);
  const baselineRequired = $derived($page.data?.connection?.lifecycle_state === "baseline_required");

  // Only show the sub-nav on the section landing pages, not the migration detail drill-down —
  // the detail page has its own breadcrumb back to Timeline and doesn't need a second nav layer.
  const onDetailPage = $derived(/\/migrations\/[^/]+$/.test(currentPath) && !isSectionRoot(currentPath));

  function isSectionRoot(path: string): boolean {
    const b = `/w/${slug}/connections/${connId}/migrations`;
    return ["", "/series", "/approvals", "/governance", "/promotion"].some(
      (seg) => path === `${b}${seg}`,
    );
  }

  const navItems = [
    {
      segment: "",
      label: "Timeline",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7.5h11M9 3.5l4 4-4 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    {
      segment: "series",
      label: "Series",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="3.5" cy="3" r="1.8" stroke="currentColor" stroke-width="1.1"/><circle cx="3.5" cy="11" r="1.8" stroke="currentColor" stroke-width="1.1"/><circle cx="10.5" cy="7" r="1.8" stroke="currentColor" stroke-width="1.1"/><path d="M3.5 4.8V9.2M5 3.6l3.8 2.6M5 10.4l3.8-2.6" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`,
    },
    {
      segment: "approvals",
      label: "Approvals",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2.5 7.3l2.8 2.8L11.5 3.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    {
      segment: "governance",
      label: "Governance",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5L12.5 3.7v3.1c0 3.3-2.3 5.9-5.5 6.7-3.2-.8-5.5-3.4-5.5-6.7V3.7L7 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`,
    },
    {
      segment: "promotion",
      label: "Promotion",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="8.5" width="4" height="4" rx="0.8" stroke="currentColor" stroke-width="1.1"/><rect x="9" y="8.5" width="4" height="4" rx="0.8" stroke="currentColor" stroke-width="1.1"/><rect x="5" y="1.5" width="4" height="4" rx="0.8" stroke="currentColor" stroke-width="1.1"/><path d="M7 5.5v3M7 8.5H3v0M7 8.5h4v0" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`,
    },
  ];

  function isActive(segment: string): boolean {
    if (segment === "") return currentPath === base;
    return currentPath === `${base}/${segment}` || currentPath.startsWith(`${base}/${segment}/`);
  }
</script>

{#if baselineRequired}
  <div class="mig-baseline-banner">
    <strong>Baseline required.</strong>
    Migration operations are disabled until baseline schema introspection completes for this connection.
    <a href="{base}/governance?tab=baseline">Manage baseline →</a>
  </div>
{/if}

{#if !onDetailPage}
  <nav class="mig-nav" aria-label="Migrations sections">
    <div class="mig-nav__inner">
      {#each navItems as item (item.segment)}
        {@const active = isActive(item.segment)}
        <a
          href="{base}{item.segment ? `/${item.segment}` : ''}"
          class="mig-nav__item"
          class:mig-nav__item--active={active}
        >
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html item.icon}
          <span>{item.label}</span>
        </a>
      {/each}
    </div>
  </nav>
{/if}

{@render children()}

<style>
  .mig-baseline-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0.625rem 1.75rem;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-bottom: 1px solid var(--warning-border);
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.4;
  }

  .mig-baseline-banner strong { color: var(--text-primary); }

  .mig-baseline-banner a {
    color: var(--brand);
    text-decoration: none;
    font-weight: 600;
    font-size: 0.75rem;
    white-space: nowrap;
  }

  .mig-nav {
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
    scrollbar-width: none;
  }
  .mig-nav::-webkit-scrollbar { display: none; }

  .mig-nav__inner {
    display: flex;
    align-items: center;
    gap: 0;
    padding: 0 1.75rem;
    max-width: 1200px;
    margin: 0 auto;
    min-width: max-content;
  }

  .mig-nav__item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.625rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    border-bottom: 2px solid transparent;
    transition: color 0.15s, border-color 0.15s;
    white-space: nowrap;
  }
  .mig-nav__item:hover { color: var(--text-primary); }
  .mig-nav__item--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  @media (max-width: 640px) {
    .mig-nav__inner { padding: 0 1rem; }
  }
</style>
