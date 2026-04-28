<script lang="ts">
  import { page } from '$app/stores';
  import Button from '$lib/components/Button.svelte';
</script>

<div style="display:flex;align-items:center;justify-content:center;min-height:300px;padding:32px;">
  <div style="max-width:400px;text-align:center;">
    <h1 style="font-size:1.25rem;font-weight:700;color:var(--text-primary);margin:0 0 8px;">Schema Error</h1>
    <p style="font-size:0.8125rem;color:var(--text-secondary);margin:0 0 16px;line-height:1.5;">
      {$page.error?.message ?? 'Failed to load schema data. The connection may be unavailable.'}
    </p>
    <div style="display:flex;gap:8px;justify-content:center;">
      <Button variant="primary" onclick={() => window.location.reload()}>Retry</Button>
      <Button variant="secondary" onclick={() => window.history.back()}>Go back</Button>
    </div>
  </div>
</div>
