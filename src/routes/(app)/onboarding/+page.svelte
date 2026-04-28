<script lang="ts">
  import { enhance } from '$app/forms';

  let { data, form } = $props();
  let loading = $state(false);
  let nameInput = $state<HTMLInputElement | null>(null);

  $effect(() => {
    nameInput?.focus();
  });

  const firstName = $derived(() => {
    const name = data.user.full_name || data.user.email.split('@')[0];
    return name.split(' ')[0];
  });
</script>

<svelte:head>
  <title>Welcome — Calyphant</title>
</svelte:head>

<div class="onboarding-page">
  <div class="onboarding-card">
    <div class="onboarding-step">Step 1 of 1</div>
    <h1 style="font-size: 1.375rem; font-weight: 700; margin: 0 0 var(--space-2); letter-spacing: -0.02em;">
      Welcome, {firstName()}
    </h1>
    <p style="font-size: 0.875rem; color: var(--text-secondary); margin: 0 0 var(--space-6); line-height: 1.6;">
      A workspace is where your team manages databases together.
      Give it a name — you can always change it later.
    </p>

    {#if form?.error}
      <div class="auth-alert auth-alert-error" style="margin-bottom: var(--space-4);">{form.error}</div>
    {/if}

    <form
      method="POST"
      action="?/create"
      use:enhance={() => {
        loading = true;
        return async ({ update }) => {
          loading = false;
          await update();
        };
      }}
    >
      <div class="auth-field" style="margin-bottom: var(--space-5);">
        <label for="workspace-name">Workspace name</label>
        <input
          bind:this={nameInput}
          id="workspace-name"
          name="name"
          type="text"
          placeholder="My Team"
          value={form?.name ?? ''}
          required
          style="width: 100%; padding: 9px 12px; font-size: 0.875rem; border: 1px solid var(--border); border-radius: var(--radius-md); background: var(--surface); color: var(--text-primary); outline: none;"
        />
      </div>

      <button type="submit" class="auth-submit" disabled={loading}>
        {loading ? 'Creating…' : 'Create workspace'}
      </button>
    </form>
  </div>
</div>
