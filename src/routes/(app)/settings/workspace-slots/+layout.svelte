<!-- src/routes/(app)/settings/workspace-slots/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import type { Snippet } from "svelte";
  import BackLink from "$lib/components/ui/BackLink.svelte";

  let { children }: { children: Snippet } = $props();

  const currentPath = $derived($page.url.pathname);
  const subNav = [
    { href: "/settings/workspace-slots", label: "Workspace slots" },
    { href: "/settings/workspace-slots/billing", label: "Billing profile" },
  ];
  const isActive = (href: string) => currentPath === href || currentPath.startsWith(href + "/");
</script>

<div class="slots-page">
  <BackLink href="/settings" label="Settings" />
  <nav class="settings-tabs" aria-label="Workspace slots sections">
    {#each subNav as item (item.href)}
      <a
        href={item.href}
        class="settings-tab {isActive(item.href) ? 'settings-tab--active' : ''}"
        aria-current={isActive(item.href) ? "page" : undefined}
      >
        {item.label}
      </a>
    {/each}
  </nav>
  {@render children()}
</div>

<style>
  .slots-page {
    max-width: 900px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .settings-tabs {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .settings-tab {
    display: inline-flex;
    align-items: center;
    padding: 0.4375rem 0.75rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    border-radius: var(--radius-md);
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }

  .settings-tab:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .settings-tab--active {
    color: var(--brand);
    background: var(--brand-subtle);
  }
</style>
