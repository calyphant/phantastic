<!-- src/routes/(app)/settings/workspace-slots/billing/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import BillingProfileForm from "$lib/components/BillingProfileForm.svelte";

  const currentPath = $derived($page.url.pathname);
  const slotsHref = "/settings/workspace-slots";

  const subNav = [
    { href: slotsHref, label: "Workspace slots" },
    { href: `${slotsHref}/billing`, label: "Billing profile" },
  ];
</script>

<svelte:head>
  <title>Billing profile — Calyphant</title>
</svelte:head>

<div class="slots-page">
  <div class="page-head">
    <div>
      <h1 class="page-title">Billing profile</h1>
      <p class="page-desc">
        Legal and tax details for purchases billed to your account, like workspace slots.
      </p>
    </div>
  </div>

  <nav class="settings-tabs" aria-label="Workspace slots sections">
    {#each subNav as item (item.href)}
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

  <BillingProfileForm scope="personal" title="Account billing profile" />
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

  .page-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 1rem;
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
    max-width: 60ch;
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
