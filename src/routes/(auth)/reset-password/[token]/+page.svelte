<script>
  import { enhance } from '$app/forms';

  let { form } = $props();
  let loading = $state(false);
</script>

<svelte:head>
  <title>Set new password — Calyphant</title>
</svelte:head>

<div class="auth-card">
  <div class="auth-header">
    <h1>Set a new password</h1>
    <p>Choose a strong password for your account.</p>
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
      <label for="reset-password">New password</label>
      <input
        id="reset-password"
        name="password"
        type="password"
        autocomplete="new-password"
        placeholder="At least 8 characters"
        minlength="8"
        required
      />
    </div>

    <div class="auth-field">
      <label for="reset-confirm">Confirm password</label>
      <input
        id="reset-confirm"
        name="confirm_password"
        type="password"
        autocomplete="new-password"
        placeholder="••••••••"
        minlength="8"
        required
      />
    </div>

    <button type="submit" class="auth-submit" disabled={loading}>
      {loading ? 'Resetting…' : 'Reset password'}
    </button>
  </form>
</div>

<div class="auth-footer">
  <a href="/login">Back to login</a>
</div>
