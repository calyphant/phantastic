<!-- src/routes/(app)/w/[workspaceSlug]/settings/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import type { Snippet } from "svelte";
  import BackLink from "$lib/components/ui/BackLink.svelte";
  import { workspaceSettingsHref, workspaceSettingsNav } from "$lib/config/workspace-settings-nav";

  let { children }: { children: Snippet } = $props();

  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);
  const settingsLinks = $derived(
    workspaceSettingsNav.map((item) => ({
      href: workspaceSettingsHref(slug, item.segment),
      label: item.label,
      Icon: item.icon,
    }))
  );
  const isActive = (href: string) => currentPath === href || currentPath.startsWith(href + "/");
</script>

<div class="settings-page">
  <BackLink href="/w/{slug}" label="Workspace" />
  <nav class="settings-tabs" aria-label="Workspace settings sections">
    {#each settingsLinks as item (item.href)}
      <a
        href={item.href}
        class="settings-tab {isActive(item.href) ? 'settings-tab--active' : ''}"
        aria-current={isActive(item.href) ? "page" : undefined}
      >
        <item.Icon size={14} />
        {item.label}
      </a>
    {/each}
  </nav>
  {@render children()}
</div>

<style>
  .settings-page {
    max-width: 860px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
  }

  .settings-tabs {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
    margin-bottom: 1.75rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .settings-tab {
    display: inline-flex;
    align-items: center;
    gap: 6px;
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
