<script lang="ts">
  import { onDestroy } from "svelte";
  import type { ConnectionResponse, MigrationEnvironmentResponse } from "$lib/api/types";
  import {
    createEnvironmentCreateState,
    ENVIRONMENT_KINDS,
    type EnvironmentClassifyFailure,
    type EnvironmentCreateFetcher,
    type EnvironmentCreateState,
  } from "$lib/stores/migrations/environment-modal-state.svelte";

  interface Props {
    connections: ConnectionResponse[];
    fetch: EnvironmentCreateFetcher;
    classifyFailure: EnvironmentClassifyFailure;
    initialConnectionId?: string;
    onSuccess?: (environment: MigrationEnvironmentResponse) => void;
    onClose: () => void;
  }

  let {
    connections,
    fetch,
    classifyFailure,
    initialConnectionId,
    onSuccess,
    onClose,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const modalState: EnvironmentCreateState = createEnvironmentCreateState({
    fetch,
    classifyFailure,
    initialConnectionId,
    onSuccess: (env) => onSuccess?.(env),
  });

  onDestroy(() => modalState.dispose());

  function handleBackdrop(): void {
    if (modalState.snapshot.phase.kind === "submitting") return;
    handleCancel();
  }
  function handleCancel(): void {
    modalState.cancel();
    onClose();
  }

  function formatKind(kind: string): string {
    return kind.charAt(0).toUpperCase() + kind.slice(1);
  }

  const phase = $derived(modalState.snapshot.phase);
  const input = $derived(modalState.snapshot.input);
  const errors = $derived(modalState.snapshot.errors);
</script>

<div
  class="env-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="env-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="env-create-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="env-modal__header">
      <div>
        <span class="env-modal__eyebrow">New environment</span>
        <h2 id="env-create-title" class="env-modal__title">Add promotion environment</h2>
        <p class="env-modal__subtitle">
          Bind a target connection to a named environment. Governance policies use these
          bindings to decide approval and backup requirements per promotion.
        </p>
      </div>
      <button
        type="button"
        class="env-modal__close"
        onclick={handleCancel}
        aria-label="Close"
        disabled={phase.kind === "submitting"}
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </header>

    <div class="env-modal__body">
      {#if phase.kind === "success"}
        <section class="env-modal__notice env-modal__notice--success" role="status">
          <h3>Environment added</h3>
          <p><code>{phase.environment.name}</code> is now in the pipeline.</p>
        </section>
      {:else}
        {#if phase.kind === "error"}
          <section class="env-modal__notice env-modal__notice--error" role="alert">
            <h3>
              {phase.failureType === "promotion_environment_conflict"
                ? "Name already in use"
                : phase.failureType === "connection_not_found"
                  ? "Connection not found"
                  : phase.failureType === "insufficient_role"
                    ? "Insufficient role"
                    : "Save failed"}
            </h3>
            <p>
              {typeof phase.failure.error.detail === "string"
                ? phase.failure.error.detail
                : phase.failure.error.error}
            </p>
          </section>
        {/if}

        <label class="env-modal__field">
          <span class="env-modal__legend">Connection</span>
          <select
            class="env-modal__input"
            value={input.connectionId}
            onchange={(e) =>
              modalState.setInput({
                connectionId: (e.currentTarget as HTMLSelectElement).value,
              })}
            disabled={phase.kind === "submitting"}
          >
            <option value="">Select a connection…</option>
            {#each connections as conn (conn.id)}
              <option value={conn.id}>{conn.name}</option>
            {/each}
          </select>
          {#if errors.connectionId}
            <span class="env-modal__field-error">{errors.connectionId}</span>
          {/if}
        </label>

        <label class="env-modal__field">
          <span class="env-modal__legend">Name</span>
          <input
            class="env-modal__input"
            type="text"
            autocomplete="off"
            spellcheck="false"
            maxlength="80"
            value={input.name}
            oninput={(e) =>
              modalState.setInput({ name: (e.currentTarget as HTMLInputElement).value })}
            disabled={phase.kind === "submitting"}
          />
          {#if errors.name}<span class="env-modal__field-error">{errors.name}</span>{/if}
        </label>

        <div class="env-modal__field-row">
          <label class="env-modal__field">
            <span class="env-modal__legend">Kind</span>
            <select
              class="env-modal__input"
              value={input.kind}
              onchange={(e) =>
                modalState.setInput({
                  kind: (e.currentTarget as HTMLSelectElement).value as typeof input.kind,
                })}
              disabled={phase.kind === "submitting"}
            >
              {#each ENVIRONMENT_KINDS as kind (kind)}
                <option value={kind}>{formatKind(kind)}</option>
              {/each}
            </select>
          </label>
          <label class="env-modal__field">
            <span class="env-modal__legend">Promotion order</span>
            <input
              class="env-modal__input"
              type="number"
              min="0"
              max="10000"
              step="1"
              value={input.promotionOrder}
              oninput={(e) => {
                const v = Number((e.currentTarget as HTMLInputElement).value);
                modalState.setInput({ promotionOrder: Number.isFinite(v) ? v : NaN });
              }}
              disabled={phase.kind === "submitting"}
            />
            {#if errors.promotionOrder}
              <span class="env-modal__field-error">{errors.promotionOrder}</span>
            {/if}
          </label>
        </div>

        <p class="env-modal__hint">
          Lower promotion orders run earlier in the pipeline (staging is usually 1,
          production 100).
        </p>

        <label class="env-modal__toggle">
          <input
            type="checkbox"
            checked={input.requiresApproval}
            onchange={(e) =>
              modalState.setInput({
                requiresApproval: (e.currentTarget as HTMLInputElement).checked,
              })}
            disabled={phase.kind === "submitting"}
          />
          Require approval before promotion.
        </label>
        <label class="env-modal__toggle">
          <input
            type="checkbox"
            checked={input.requiresBackup}
            onchange={(e) =>
              modalState.setInput({
                requiresBackup: (e.currentTarget as HTMLInputElement).checked,
              })}
            disabled={phase.kind === "submitting"}
          />
          Require backup before promotion.
        </label>
      {/if}
    </div>

    <footer class="env-modal__footer">
      {#if phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else}
        <button
          type="button"
          class="btn btn-secondary"
          onclick={handleCancel}
          disabled={phase.kind === "submitting"}
        >
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-primary"
          disabled={!modalState.canSubmit}
          onclick={() => void modalState.submit()}
        >
          {phase.kind === "submitting" ? "Adding…" : "Add environment"}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .env-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: center;
    padding: 1.25rem;
  }
  .env-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(520px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: env-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  @keyframes env-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }
  .env-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }
  .env-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
  }
  .env-modal__title {
    margin: 0.125rem 0 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }
  .env-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .env-modal__close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }
  .env-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }
  .env-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }
  .env-modal__field {
    display: grid;
    gap: 0.375rem;
  }
  .env-modal__field-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }
  .env-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }
  .env-modal__hint {
    margin: 0;
    font-size: 0.7rem;
    color: var(--text-muted);
  }
  .env-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }
  .env-modal__input:focus {
    outline: 2px solid var(--brand, #6366f1);
    outline-offset: -1px;
  }
  .env-modal__field-error {
    font-size: 0.7rem;
    color: var(--error);
  }
  .env-modal__toggle {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
    color: var(--text-secondary);
  }
  .env-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }
  .env-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }
  .env-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }
  .env-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .env-modal__notice--success h3 {
    color: var(--success);
  }
  .env-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .env-modal__notice--error h3 {
    color: var(--error);
  }
  .env-modal__notice code {
    font-family: var(--font-mono);
    font-size: 0.75rem;
  }
  .env-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
