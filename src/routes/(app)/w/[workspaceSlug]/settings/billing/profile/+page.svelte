<!-- src/routes/(app)/w/[workspaceSlug]/settings/billing/profile/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import BillingProfileForm from "$lib/components/BillingProfileForm.svelte";

  const workspace = $derived($page.data?.workspace);
</script>

<svelte:head>
  <title>Billing profile — {workspace?.name ?? "Workspace"}</title>
</svelte:head>

<div class="billing-content">
  <div class="page-head">
    <div>
      <h1 class="page-title">Billing profile</h1>
      <p class="page-desc">Legal and tax details for this workspace's invoices.</p>
    </div>
  </div>

  <BillingProfileForm
    scope="workspace"
    workspaceId={workspace?.id}
    title="Workspace billing profile"
  />
</div>

<style>
  .billing-content {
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
</style>
