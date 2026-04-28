<script lang="ts">
  import { page } from '$app/stores';
  import Button from '$lib/components/Button.svelte';
</script>

<div class="ws-error">
  <div class="ws-error-card">
    {#if $page.status === 404}
      <h1>Not found</h1>
      <p>This page doesn't exist in this workspace. It may have been moved or deleted.</p>
    {:else if $page.status === 403}
      <h1>No access</h1>
      <p>You don't have permission to view this. Ask a workspace admin for access.</p>
    {:else}
      <h1>Something went wrong</h1>
      <p>{$page.error?.message ?? 'An unexpected error occurred. Please try again.'}</p>
    {/if}
    <div style="margin-top: 16px; display: flex; gap: 8px;">
      <Button variant="primary" onclick={() => window.location.reload()}>Reload</Button>
      <Button variant="secondary" onclick={() => window.history.back()}>Go back</Button>
    </div>
  </div>
</div>

<style>
  .ws-error {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 400px;
    padding: 32px;
  }
  .ws-error-card {
    max-width: 420px;
    text-align: center;
  }
  .ws-error-card h1 {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary, #e0e0e0);
    margin: 0 0 8px;
  }
  .ws-error-card p {
    font-size: 0.8125rem;
    color: var(--text-secondary, #999);
    margin: 0;
    line-height: 1.5;
  }
</style>
