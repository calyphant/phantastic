<!-- src/routes/(app)/workspaces/new/+page.svelte -->
<script lang="ts">
  import { createCalyphantApi } from "$lib/api";
  import { toast } from "$lib/stores/toast.svelte";
  import { refreshAccountSession } from "$lib/utils/auth-session";
  import { enterWorkspace, workspaceEntryFailureMessage } from "$lib/utils/workspace-entry";

  const api = createCalyphantApi({ baseUrl: "/api/v1" });

  let name = $state("");
  let loading = $state(false);
  let error = $state("");

  function validateName(v: string) {
    if (!v.trim()) return "Give your workspace a name.";
    if (v.trim().length < 2) return "Name needs at least 2 characters.";
    if (v.trim().length > 80) return "Name must be 80 characters or fewer.";
    return "";
  }

  async function create() {
    const err = validateName(name);
    if (err) {
      error = err;
      return;
    }
    error = "";
    loading = true;

    try {
      const accountSession = await refreshAccountSession();
      if (!accountSession.ok) {
        error = accountSession.message;
        return;
      }

      const result = await api.iam.teams.createWorkspace(
        { name: name.trim() },
        accountSession.accessToken
      );
      if (!result.ok) {
        error = result.error.error ?? "Something went wrong. Try again.";
        return;
      }

      const data = result.data;
      const entry = await enterWorkspace({ id: data.id, slug: data.slug });
      if (!entry.ok) {
        error = workspaceEntryFailureMessage(entry);
        return;
      }

      toast.success("Workspace created", `"${data.name}" is ready.`);
    } catch {
      error = "Network error. Check your connection.";
    } finally {
      loading = false;
    }
  }
</script>

<svelte:head>
  <title>New Workspace — Calyphant</title>
</svelte:head>

<div class="new-ws-page">
  <div class="new-ws-card">
    <div class="new-ws-card__icon">
      <svg width="22" height="22" viewBox="0 0 22 22" fill="none">
        <rect x="2" y="2" width="8" height="8" rx="2" stroke="var(--brand)" stroke-width="1.5" />
        <rect x="12" y="2" width="8" height="8" rx="2" stroke="var(--brand)" stroke-width="1.5" />
        <rect x="2" y="12" width="8" height="8" rx="2" stroke="var(--brand)" stroke-width="1.5" />
        <rect x="12" y="12" width="8" height="8" rx="2" stroke="var(--brand)" stroke-width="1.5" />
      </svg>
    </div>

    <h1 class="new-ws-card__title">Create a workspace</h1>
    <p class="new-ws-card__sub">
      A workspace is your home base — it holds your database connections, your team, migrations, and
      backups. You can create as many as your plan allows.
    </p>

    <div class="form">
      <div class="field">
        <label for="ws-name" class="field__label">Workspace name</label>
        <input
          id="ws-name"
          type="text"
          bind:value={name}
          placeholder="e.g. Acme Corp, Side Project"
          class="field__input {error ? 'field__input--error' : ''}"
          maxlength="80"
          onkeydown={(e) => e.key === "Enter" && create()}
        />
        {#if error}<p class="field__error">{error}</p>{/if}
        <p class="field__hint">
          This becomes part of your URL:
          <code
            >calyphant.com/w/{name.trim().toLowerCase().replace(/\s+/g, "-") ||
              "your-workspace"}</code
          >
        </p>
      </div>

      <div class="form__actions">
        <a href="/workspaces" class="btn-back">← Cancel</a>
        <button class="btn-create" onclick={create} disabled={loading}>
          {#if loading}
            <span class="spinner"></span>
            Creating…
          {:else}
            Create workspace
          {/if}
        </button>
      </div>
    </div>

    <div class="feature-list">
      {#each ["Connect unlimited databases (within your plan)", "Invite your team with role-based access", "Full migration history and one-click rollbacks", "Automated backups and schema diff tools"] as feat (feat)}
        <div class="feature-item">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
            <path
              d="M2 7l3.5 3.5L12 3"
              stroke="var(--brand)"
              stroke-width="1.4"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <span>{feat}</span>
        </div>
      {/each}
    </div>
  </div>
</div>

<style>
  .new-ws-page {
    min-height: calc(100vh - 52px);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 3rem 1.5rem;
  }

  .new-ws-card {
    width: 100%;
    max-width: 500px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl);
    padding: 2.5rem;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
    box-shadow: var(--shadow-md);
    animation: slide-up 0.3s var(--ease-out) both;
  }

  @keyframes slide-up {
    from {
      opacity: 0;
      transform: translateY(12px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .new-ws-card__icon {
    width: 48px;
    height: 48px;
    border-radius: var(--radius-lg);
    background: var(--brand-subtle);
    border: 1px solid var(--brand-border);
    display: flex;
    align-items: center;
    justify-content: center;
  }

  .new-ws-card__title {
    font-family: var(--font-mono);
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    margin: 0;
  }

  .new-ws-card__sub {
    font-size: 0.875rem;
    color: var(--text-secondary);
    margin: 0;
    line-height: 1.6;
  }

  .form {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .field__label {
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-secondary);
  }

  .field__input {
    padding: 0.625rem 0.875rem;
    font-family: var(--font-sans);
    font-size: 0.9375rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
  }

  .field__input::placeholder {
    color: var(--text-muted);
  }
  .field__input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .field__input--error {
    border-color: var(--error);
  }

  .field__error {
    font-size: 0.75rem;
    color: var(--error);
    margin: 0;
  }

  .field__hint {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    line-height: 1.5;
  }

  .field__hint code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    padding: 1px 4px;
    border-radius: var(--radius-xs);
    color: var(--text-secondary);
  }

  .form__actions {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 10px;
  }

  .btn-back {
    font-size: 0.875rem;
    color: var(--text-muted);
    text-decoration: none;
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-sm);
    transition:
      color var(--duration-fast),
      background var(--duration-fast);
  }

  .btn-back:hover {
    color: var(--text-secondary);
    background: var(--surface-subtle);
  }

  .btn-create {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 0.5625rem 1.25rem;
    background: var(--brand);
    color: #fff;
    font-family: var(--font-sans);
    font-size: 0.875rem;
    font-weight: 600;
    border: none;
    border-radius: var(--radius-md);
    cursor: pointer;
    transition: background var(--duration-fast);
  }

  .btn-create:hover:not(:disabled) {
    background: var(--brand-hover);
  }
  .btn-create:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .spinner {
    width: 14px;
    height: 14px;
    border: 2px solid rgba(255, 255, 255, 0.3);
    border-top-color: #fff;
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .feature-list {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 1rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .feature-item {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
</style>
