<!-- src/routes/(app)/settings/workspace-slots/billing/+page.svelte -->
<script lang="ts">
  import BillingProfileForm from "$lib/components/BillingProfileForm.svelte";
</script>

<svelte:head>
  <title>Billing profile — Calyphant</title>
</svelte:head>

<div class="page-head">
  <div>
    <h1 class="page-title">Billing profile</h1>
    <p class="page-desc">
      Legal and tax details for purchases billed to your account, like workspace slots.
    </p>
  </div>
</div>

<BillingProfileForm scope="personal" title="Account billing profile" />

<style>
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
</style>
