<script lang="ts">
  import { onDestroy } from "svelte";
  import type { ConnectionResponse, MigrationEnvironmentResponse } from "#lib/api/types.ts";
  import {
    createEnvironmentDeleteState,
    type EnvironmentClassifyFailure,
    type EnvironmentDeleteFetcher,
    type EnvironmentDeleteState,
  } from "#lib/stores/migrations/environment-modal-state.svelte.ts";

  interface Props {
    environment: MigrationEnvironmentResponse;
    connections: ConnectionResponse[];
    fetch: EnvironmentDeleteFetcher;
    classifyFailure: EnvironmentClassifyFailure;
    onSuccess?: (environmentId: string) => void;
    onNotFound?: (environmentId: string) => void;
    onClose: () => void;
  }

  let { environment, connections, fetch, classifyFailure, onSuccess, onNotFound, onClose }: Props =
    $props();

  // svelte-ignore state_referenced_locally
  const initialEnvironment = environment;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const modalState: EnvironmentDeleteState = createEnvironmentDeleteState({
    environment: initialEnvironment,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    onSuccess: (id) => onSuccess?.(id),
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
  const boundConnection = $derived(
    connections.find((c) => c.id === environment.connection_id)?.name ?? environment.connection_id
  );

  // A `promotion_environment_not_found` here means someone else already
  // removed the environment between open and confirm. Tell the outer page
  // so it can drop the row and close this modal.
  $effect(() => {
    if (phase.kind === "error" && phase.failureType === "promotion_environment_not_found") {
      onNotFound?.(environment.id);
    }
  });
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
    role="alertdialog"
    aria-modal="true"
    aria-labelledby="env-delete-title"
    aria-describedby="env-delete-desc"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="env-modal__header">
      <div>
        <span class="env-modal__eyebrow env-modal__eyebrow--danger">Delete environment</span>
        <h2 id="env-delete-title" class="env-modal__title">Delete "{environment.name}"?</h2>
        <p id="env-delete-desc" class="env-modal__subtitle">
          This removes the environment immediately — there is no blocking on active promotion runs.
          Past promotions keep the audit trail; future policy checks fall back cleanly.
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

    <dl class="env-modal__stats">
      <div>
        <dt>Connection</dt>
        <dd>{boundConnection}</dd>
      </div>
      <div>
        <dt>Kind</dt>
        <dd>{formatKind(environment.kind)}</dd>
      </div>
      <div>
        <dt>Promotion order</dt>
        <dd>{environment.promotion_order}</dd>
      </div>
      <div>
        <dt>Gates</dt>
        <dd>
          {environment.requires_approval ? "Approval" : "No approval"} ·
          {environment.requires_backup ? "Backup" : "No backup"}
        </dd>
      </div>
    </dl>

    {#if phase.kind === "error"}
      <section class="env-modal__notice env-modal__notice--error" role="alert">
        <h3>
          {phase.failureType === "promotion_environment_not_found"
            ? "Environment no longer exists"
            : phase.failureType === "insufficient_role"
              ? "Insufficient role"
              : "Delete failed"}
        </h3>
        <p>
          {phase.failureType === "promotion_environment_not_found"
            ? "The list will refresh."
            : typeof phase.failure.error.detail === "string"
              ? phase.failure.error.detail
              : phase.failure.error.error}
        </p>
      </section>
    {/if}

    <footer class="env-modal__footer">
      {#if phase.kind === "deleted"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else}
        <button
          type="button"
          class="btn btn-ghost"
          onclick={handleCancel}
          disabled={phase.kind === "submitting"}
        >
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-danger"
          disabled={!modalState.canSubmit}
          onclick={() => modalState.submit()}
        >
          {phase.kind === "submitting" ? "Deleting…" : "Delete environment"}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .env-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 50%, transparent);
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
    width: min(460px, calc(100dvw - 2.5rem));
    padding: 1rem 1.125rem;
    display: grid;
    gap: 0.75rem;
    animation: env-modal-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
  }
  @keyframes env-modal-in {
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
  }
  .env-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--text-muted);
  }
  .env-modal__eyebrow--danger {
    color: var(--error);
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
    font-size: 0.8125rem;
    color: var(--text-secondary);
    line-height: 1.5;
  }
  .env-modal__close {
    background: none;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    padding: 4px;
    border-radius: 6px;
    flex-shrink: 0;
  }
  .env-modal__close:hover:not(:disabled) {
    color: var(--text-primary);
  }
  .env-modal__close:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
  .env-modal__stats {
    margin: 0;
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.375rem;
  }
  .env-modal__stats > div {
    padding: 0.375rem 0.5rem;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  .env-modal__stats dt {
    margin: 0;
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }
  .env-modal__stats dd {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .env-modal__notice {
    padding: 0.5rem 0.75rem;
    border-radius: 8px;
    border: 1px solid color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
  }
  .env-modal__notice--error h3 {
    margin: 0 0 0.25rem;
    font-size: 0.8125rem;
    color: var(--error);
  }
  .env-modal__notice p {
    margin: 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }
  .env-modal__footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
