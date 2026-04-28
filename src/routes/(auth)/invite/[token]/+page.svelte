<script>
  import { enhance } from '$app/forms';

  let { data, form } = $props();
  let loading = $state(false);
</script>

<svelte:head>
  <title>Accept invitation — Calyphant</title>
</svelte:head>

<div class="auth-card">
  <div class="auth-header">
    <h1>You've been invited</h1>
    <p>Someone invited you to collaborate on their workspace.</p>
  </div>

  {#if form?.error}
    <div class="auth-alert auth-alert-error">{form.error}</div>
  {/if}

  <form
    method="POST"
    action="?/accept"
    class="auth-form"
    use:enhance={() => {
      loading = true;
      return async ({ update }) => {
        loading = false;
        await update();
      };
    }}
  >
    <input type="hidden" name="invite_token" value={data.inviteToken} />

    <button type="submit" class="auth-submit" disabled={loading}>
      {loading ? 'Joining…' : 'Accept invitation'}
    </button>
  </form>

  <div style="text-align: center; margin-top: var(--space-4);">
    <a href="/" style="font-size: 0.8125rem; color: var(--text-muted);">No thanks, take me home</a>
  </div>
</div>
