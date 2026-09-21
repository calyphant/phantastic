<!-- src/routes/(app)/w/[workspaceSlug]/settings/billing/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import type { Snippet } from "svelte";
  import BackLink from "$lib/components/ui/BackLink.svelte";

  let { children }: { children: Snippet } = $props();

  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);
  const base = $derived(`/w/${slug}/settings/billing`);
  const hubHref = $derived(`/w/${slug}/settings`);

  const subNav = $derived([
    { href: base, label: "Overview" },
    { href: `${base}/profile`, label: "Billing profile" },
    { href: `${base}/limits`, label: "Usage" },
    { href: `${base}/ai-credits`, label: "AI credits" },
  ]);
  const isActive = (href: string) =>
    href === base
      ? currentPath === href
      : currentPath === href || currentPath.startsWith(href + "/");
</script>

<div class="billing-shell">
  <BackLink href={hubHref} label="Settings" />
  <nav class="sub-tabs" aria-label="Billing sections">
    {#each subNav as item (item.href)}
      <a
        href={item.href}
        class="sub-tab {isActive(item.href) ? 'sub-tab--active' : ''}"
        aria-current={isActive(item.href) ? "page" : undefined}
      >
        {item.label}
      </a>
    {/each}
  </nav>
  {@render children()}
</div>

<style>
  .billing-shell {
    max-width: 900px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
    width: 100%;
    box-sizing: border-box;
  }

  .sub-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.375rem;
    padding-bottom: 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .sub-tab {
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    padding: 0.3rem 0.6rem;
    border-radius: var(--radius-md);
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }

  .sub-tab:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .sub-tab--active {
    color: var(--text-primary);
    background: var(--surface-subtle);
    font-weight: 600;
  }
</style>
