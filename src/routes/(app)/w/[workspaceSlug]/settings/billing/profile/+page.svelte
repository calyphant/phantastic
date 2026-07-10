<!-- src/routes/(app)/w/[workspaceSlug]/settings/billing/profile/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { workspaceSettingsHref, workspaceSettingsNav } from "$lib/config/workspace-settings-nav";
  import BillingProfileForm from "$lib/components/BillingProfileForm.svelte";

  const workspace = $derived($page.data?.workspace);
  const slug = $derived(($page.params as Record<string, string>).workspaceSlug);
  const currentPath = $derived($page.url.pathname);

  const settingsLinks = $derived(
    workspaceSettingsNav.map((item) => ({
      href: workspaceSettingsHref(slug, item.segment),
      label: item.label,
    }))
  );
</script>

<svelte:head>
  <title>Billing profile — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="billing-page">
  <div class="page-head">
    <div>
      <h1 class="page-title">Billing profile</h1>
      <p class="page-desc">Legal and tax details for this workspace's invoices.</p>
    </div>
  </div>

  <nav class="settings-tabs" aria-label="Workspace settings sections">
    {#each settingsLinks as item (item.href)}
      <a
        href={item.href}
        class="settings-tab {currentPath === item.href || currentPath.startsWith(item.href + '/')
          ? 'settings-tab--active'
          : ''}"
      >
        {item.label}
      </a>
    {/each}
  </nav>

  <BillingProfileForm
    scope="workspace"
    workspaceId={workspace?.id}
    title="Workspace billing profile"
  />
</div>

<style>
  .billing-page {
    max-width: 900px;
    margin: 0 auto;
    padding: 2rem 1.5rem 4rem;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
    padding-bottom: 0.25rem;
  }

  .page-title {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0 0 0.25rem;
  }

  .page-desc {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .settings-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding-bottom: 0.25rem;
    border-bottom: 1px solid var(--border);
  }

  .settings-tab {
    display: inline-flex;
    align-items: center;
    border: 1px solid transparent;
    border-radius: 999px;
    padding: 0.4rem 0.7rem;
    font-size: 0.8rem;
    font-weight: 500;
    color: var(--text-secondary);
    text-decoration: none;
    transition:
      color var(--duration-fast),
      border-color var(--duration-fast),
      background var(--duration-fast);
  }

  .settings-tab:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .settings-tab--active {
    color: var(--brand);
    border-color: color-mix(in srgb, var(--brand) 30%, transparent);
    background: color-mix(in srgb, var(--brand) 10%, var(--surface));
  }
</style>
