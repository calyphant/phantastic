<script>
  import { page } from '$app/stores';
</script>

<svelte:head>
  <title>Something went wrong — Calyphant</title>
</svelte:head>

<div class="app-content">
  <div class="empty-state">
    <h3>
      {#if $page.status === 404}
        Page not found
      {:else}
        Something went wrong
      {/if}
    </h3>
    <p>
      {#if $page.status === 404}
        This page doesn't exist or you don't have access to it.
      {:else if $page.error?.message}
        {$page.error.message}
      {:else}
        An unexpected error occurred. Please try again.
      {/if}
    </p>
    <a href="/workspaces" class="btn btn-primary btn-sm">Back to workspaces</a>
  </div>
</div>
