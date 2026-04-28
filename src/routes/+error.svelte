<script>
  import { page } from '$app/stores';
</script>

<svelte:head>
  <title>Something went wrong — Calyphant</title>
</svelte:head>

<div class="root-error">
  <div class="root-error-inner">
    <span class="root-error-code">{$page.status}</span>
    <h1>Something went wrong</h1>
    <p>
      {#if $page.status === 404}
        The page you're looking for doesn't exist or has been moved.
      {:else}
        An unexpected error occurred. If this keeps happening, please contact support.
      {/if}
    </p>
    <div class="root-error-actions">
      <a href="/" class="btn btn-primary btn-lg">Back to home</a>
    </div>
    {#if $page.error?.message}
      <details class="root-error-details">
        <summary>Technical details</summary>
        <code>{$page.error.message}</code>
      </details>
    {/if}
  </div>
</div>

<style>
  .root-error {
    min-height: 100dvh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--space-8);
    background: var(--bg);
  }

  .root-error-inner {
    text-align: center;
    max-width: 480px;
  }

  .root-error-code {
    font-family: var(--font-mono);
    font-size: 4rem;
    font-weight: 700;
    color: var(--brand);
    line-height: 1;
    display: block;
    margin-bottom: var(--space-4);
    letter-spacing: -0.04em;
  }

  .root-error-inner h1 {
    font-size: 1.5rem;
    margin: 0 0 var(--space-3);
  }

  .root-error-inner p {
    color: var(--text-secondary);
    margin: 0 0 var(--space-8);
    line-height: 1.6;
  }

  .root-error-actions {
    margin-bottom: var(--space-8);
  }

  .root-error-details {
    text-align: left;
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .root-error-details summary {
    cursor: pointer;
    margin-bottom: var(--space-2);
  }

  .root-error-details code {
    display: block;
    padding: var(--space-3);
    background: var(--surface-subtle);
    border-radius: var(--radius-md);
    word-break: break-all;
  }
</style>
