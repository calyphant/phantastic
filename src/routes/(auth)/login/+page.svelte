<script>
  import { enhance } from '$app/forms';

  let { form } = $props();
  let loading = $state(false);
</script>

<svelte:head>
  <title>Log in — Calyphant</title>
  <meta name="description" content="Log in to your Calyphant workspace." />
</svelte:head>

<div class="auth-card">
  <div class="auth-header">
    <h1>Welcome back</h1>
    <p>Log in to your workspace</p>
  </div>

  {#if form?.error}
    <div class="auth-alert auth-alert-error">{form.error}</div>
  {/if}

  {#if form?.needsVerification}
    <div class="auth-alert auth-alert-info">
      Didn't get the email? <a href="/verify-email?resend={form.email}">Resend verification</a>
    </div>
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
      <label for="login-email">Email</label>
      <input
        id="login-email"
        name="email"
        type="email"
        autocomplete="email"
        placeholder="you@example.com"
        value={form?.email ?? ''}
        required
      />
    </div>

    <div class="auth-field">
      <div class="auth-field-row">
        <label for="login-password">Password</label>
        <a href="/forgot-password">Forgot password?</a>
      </div>
      <input
        id="login-password"
        name="password"
        type="password"
        autocomplete="current-password"
        placeholder="••••••••"
        required
      />
    </div>

    <button type="submit" class="auth-submit" disabled={loading}>
      {loading ? 'Logging in…' : 'Log in'}
    </button>
  </form>
</div>

<div class="auth-footer">
  Don't have an account? <a href="/register">Sign up</a>
</div>
