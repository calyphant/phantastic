<script>
  import { enhance } from '$app/forms';

  let { form } = $props();
  let loading = $state(false);
</script>

<svelte:head>
  <title>Reset password — Calyphant</title>
  <meta name="description" content="Reset your Calyphant account password." />
</svelte:head>

<div class="auth-card">
  {#if form?.success}
    <div class="auth-success">
      <div class="auth-success-icon">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
      </div>
      <h2>Check your email</h2>
      <p>
        If an account exists for <strong>{form.email}</strong>, 
        we sent a link to reset your password. The link expires in 1 hour.
      </p>
      <a href="/login" class="btn btn-secondary" style="width: 100%; justify-content: center;">Back to login</a>
    </div>
  {:else}
    <div class="auth-header">
      <h1>Forgot your password?</h1>
      <p>Enter your email and we'll send you a reset link.</p>
    </div>

    {#if form?.error}
      <div class="auth-alert auth-alert-error">{form.error}</div>
    {/if}

    <form
      method="POST"
      class="auth-form"
      use:enhance={() => {
        loading = true;
        return async ({ update }) => {
          loading = false;
          await update();
        };
      }}
    >
      <div class="auth-field">
        <label for="forgot-email">Email</label>
        <input
          id="forgot-email"
          name="email"
          type="email"
          autocomplete="email"
          placeholder="you@example.com"
          required
        />
      </div>

      <button type="submit" class="auth-submit" disabled={loading}>
        {loading ? 'Sending…' : 'Send reset link'}
      </button>
    </form>
  {/if}
</div>

<div class="auth-footer">
  Remember your password? <a href="/login">Log in</a>
</div>
