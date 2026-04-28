<script>
  import { enhance } from '$app/forms';

  let { data, form } = $props();
  let loading = $state(false);
</script>

<svelte:head>
  <title>Verify email — Calyphant</title>
</svelte:head>

<div class="auth-card">
  {#if data.status === 'error'}
    <!-- Verification failed -->
    <div class="auth-header">
      <h1>Verification failed</h1>
      <p>{data.error}</p>
    </div>
    <div style="display: flex; flex-direction: column; gap: var(--space-3);">
      <a href="/register" class="btn btn-primary" style="width: 100%; justify-content: center;">Sign up again</a>
      <a href="/login" class="btn btn-secondary" style="width: 100%; justify-content: center;">Back to login</a>
    </div>

  {:else if data.status === 'resend' || form?.resent}
    <!-- Resend verification form -->
    <div class="auth-header">
      <h1>Resend verification</h1>
      <p>Enter your email and we'll send a new verification link.</p>
    </div>

    {#if form?.resent}
      <div class="auth-alert auth-alert-success">Verification email sent. Check your inbox.</div>
    {/if}

    {#if form?.error}
      <div class="auth-alert auth-alert-error">{form.error}</div>
    {/if}

    <form
      method="POST"
      action="?/resend"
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
        <label for="resend-email">Email</label>
        <input
          id="resend-email"
          name="email"
          type="email"
          autocomplete="email"
          placeholder="you@example.com"
          value={data.email ?? ''}
          required
        />
      </div>
      <button type="submit" class="auth-submit" disabled={loading}>
        {loading ? 'Sending…' : 'Resend verification'}
      </button>
    </form>

  {:else}
    <!-- Waiting state (no token in URL) -->
    <div class="auth-success">
      <div class="auth-success-icon">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>
      </div>
      <h2>Check your email</h2>
      <p>Click the verification link we sent to activate your account. The link expires in 24 hours.</p>
      <a href="/login" class="btn btn-secondary" style="width: 100%; justify-content: center;">Back to login</a>
    </div>
  {/if}
</div>

<div class="auth-footer">
  Didn't receive it? <a href="/verify-email?resend=">Resend verification email</a>
</div>
