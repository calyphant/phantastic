<script>
  import { enhance } from '$app/forms';

  let { form } = $props();
  let loading = $state(false);
</script>

<svelte:head>
  <title>Create your account — Calyphant</title>
  <meta name="description" content="Sign up for Calyphant. Free forever — no credit card required." />
</svelte:head>

<div class="auth-card">
  {#if form?.success}
    <div class="auth-success">
      <div class="auth-success-icon">
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
      </div>
      <h2>Check your email</h2>
      <p>
        We sent a verification link to <strong>{form.email}</strong>. 
        Click the link to activate your account.
      </p>
      <a href="/login" class="btn btn-secondary" style="width: 100%; justify-content: center;">Back to login</a>
    </div>
  {:else}
    <div class="auth-header">
      <h1>Create your workspace</h1>
      <p>Free forever. No credit card needed.</p>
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
        <label for="reg-name">Full name <span style="color: var(--text-muted); font-weight: 400;">(optional)</span></label>
        <input
          id="reg-name"
          name="full_name"
          type="text"
          autocomplete="name"
          placeholder="Ada Lovelace"
          value={form?.full_name ?? ''}
        />
      </div>

      <div class="auth-field">
        <label for="reg-email">Email</label>
        <input
          id="reg-email"
          name="email"
          type="email"
          autocomplete="email"
          placeholder="you@example.com"
          value={form?.email ?? ''}
          required
        />
      </div>

      <div class="auth-field">
        <label for="reg-password">Password</label>
        <input
          id="reg-password"
          name="password"
          type="password"
          autocomplete="new-password"
          placeholder="At least 8 characters"
          minlength="8"
          required
        />
      </div>

      <div class="auth-field">
        <label for="reg-confirm">Confirm password</label>
        <input
          id="reg-confirm"
          name="confirm_password"
          type="password"
          autocomplete="new-password"
          placeholder="••••••••"
          minlength="8"
          required
        />
      </div>

      <button type="submit" class="auth-submit" disabled={loading}>
        {loading ? 'Creating account…' : 'Create account'}
      </button>
    </form>

    <p style="font-size: 0.75rem; color: var(--text-muted); text-align: center; margin-top: var(--space-4); line-height: 1.5;">
      By signing up, you agree to our <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.
    </p>
  {/if}
</div>

{#if !form?.success}
  <div class="auth-footer">
    Already have an account? <a href="/login">Log in</a>
  </div>
{/if}
