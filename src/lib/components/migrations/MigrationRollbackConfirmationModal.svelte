<script lang="ts">
  import { onDestroy, untrack } from "svelte";
  import type { MigrationApplyLeaseState, MigrationResponse } from "#lib/api/types.ts";
  import {
    createRollbackConfirmationState,
    type ClassifyFailure,
    type RollbackConfirmationState,
    type RollbackFetcher,
  } from "#lib/stores/migrations/rollback-confirmation-state.svelte.ts";

  interface Props {
    connectionId: string;
    migration: MigrationResponse;
    fetch: RollbackFetcher;
    classifyFailure: ClassifyFailure;
    applyLeaseState?: MigrationApplyLeaseState | null;
    onSuccess?: (migration: MigrationResponse) => void;
    onClose: () => void;
  }

  let {
    connectionId,
    migration,
    fetch,
    classifyFailure,
    applyLeaseState = null,
    onSuccess,
    onClose,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialMigration = migration;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;
  // svelte-ignore state_referenced_locally
  const initialLease = applyLeaseState;

  const state: RollbackConfirmationState = createRollbackConfirmationState({
    connectionId: initialConnectionId,
    migration: initialMigration,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    applyLeaseState: initialLease,
    onSuccess: (m) => onSuccess?.(m),
  });

  $effect(() => {
    const next = applyLeaseState;
    // setApplyLeaseState reads and reassigns the state module's own snapshot
    // internally — without untrack, those reads register as dependencies of
    // this effect, which the write then re-triggers, forever.
    untrack(() => state.setApplyLeaseState(next));
  });

  onDestroy(() => state.dispose());

  function handleBackdrop(): void {
    handleCancel();
  }

  function handleCancel(): void {
    state.cancel();
    onClose();
  }

  function formatTimestamp(iso: string | null | undefined): string {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso;
    return d.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  }
</script>

<div
  class="rollback-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="rollback-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="rollback-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="rollback-modal__header">
      <div>
        <span class="rollback-modal__eyebrow">Roll back migration</span>
        <h2 id="rollback-modal-title" class="rollback-modal__title">{migration.label}</h2>
        <p class="rollback-modal__subtitle">
          <code>{migration.version}</code>
          {#if migration.applied_at}
            <span>applied <time datetime={migration.applied_at}>{formatTimestamp(migration.applied_at)}</time></span>
          {/if}
        </p>
      </div>
      <button
        type="button"
        class="rollback-modal__close"
        onclick={handleCancel}
        aria-label="Close"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"
          ><path
            d="M3 3l10 10M13 3L3 13"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          /></svg
        >
      </button>
    </header>

    <div class="rollback-modal__body">
      {#if state.snapshot.phase.kind === "baseline_forbidden"}
        <section class="rollback-modal__notice rollback-modal__notice--forbidden" role="status">
          <h3>Rollback is not available</h3>
          <p>{state.snapshot.phase.reason}</p>
          <p class="rollback-modal__aside">
            Use a new migration to reverse the change instead of rolling back.
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "lock_held"}
        <section class="rollback-modal__notice rollback-modal__notice--lock" role="status">
          <h3>Another operation is running</h3>
          {#if state.snapshot.phase.lease.holder_id}
            <p>
              Held by <code>{state.snapshot.phase.lease.holder_id}</code>
              {#if state.snapshot.phase.lease.operation}
                running <code>{state.snapshot.phase.lease.operation}</code>
              {/if}
            </p>
          {:else}
            <p>An apply or rollback is holding the connection lock.</p>
          {/if}
          {#if state.snapshot.phase.lease.expires_at}
            <p class="rollback-modal__aside">
              Lock expires <time datetime={String(state.snapshot.phase.lease.expires_at)}
                >{state.snapshot.phase.lease.expires_at}</time
              >.
            </p>
          {/if}
        </section>
      {:else if state.snapshot.phase.kind === "success"}
        <section class="rollback-modal__notice rollback-modal__notice--success" role="status">
          <h3>Rollback complete</h3>
          <p>
            <code>{state.snapshot.phase.migration.label}</code> has been rolled back. Timeline and schema
            state have been refreshed.
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "error"}
        <section class="rollback-modal__notice rollback-modal__notice--error" role="alert">
          <h3>Rollback failed</h3>
          <p>
            {typeof state.snapshot.phase.failure.error.detail === "string"
              ? state.snapshot.phase.failure.error.detail
              : state.snapshot.phase.failure.error.error}
          </p>
          {#if state.snapshot.phase.failure.error.request_id}
            <p class="rollback-modal__aside">
              Request id <code>{state.snapshot.phase.failure.error.request_id}</code>
            </p>
          {/if}
        </section>
      {:else}
        <section class="rollback-modal__warning" role="status">
          <h3>This will reverse an applied migration</h3>
          <p>
            Rolling back runs the migration's down SQL against the connection. Data changes made by
            the up SQL will be reversed if the down SQL is complete; anything the down SQL does not
            handle stays as-is.
          </p>
          {#if migration.risk_level && migration.risk_level !== "normal"}
            <p class="rollback-modal__risk" data-risk={migration.risk_level}>
              Risk level: <strong>{migration.risk_level}</strong>
            </p>
          {/if}
        </section>
      {/if}
    </div>

    <footer class="rollback-modal__footer">
      {#if state.snapshot.phase.kind === "success"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
      {:else}
        <button type="button" class="btn btn-ghost" onclick={handleCancel}>
          Cancel
        </button>
        <button
          type="button"
          class="btn btn-danger"
          disabled={!state.canSubmit}
          onclick={() => state.submit()}
        >
          {#if state.snapshot.phase.kind === "submitting"}
            Rolling back…
          {:else}
            Roll back migration
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .rollback-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: end;
    padding: 1.25rem;
  }

  .rollback-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(520px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: rollback-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom right;
  }

  @keyframes rollback-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .rollback-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .rollback-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--warning, var(--text-muted));
    margin-bottom: 0.125rem;
  }

  .rollback-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .rollback-modal__subtitle {
    margin: 0.25rem 0 0;
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
    align-items: center;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .rollback-modal__subtitle code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--text-muted);
  }

  .rollback-modal__close {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    border-radius: var(--radius-md, 6px);
    border: none;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
  }

  .rollback-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .rollback-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .rollback-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }

  .rollback-modal__warning,
  .rollback-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: var(--radius-md, 8px);
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .rollback-modal__warning h3,
  .rollback-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }

  .rollback-modal__warning p,
  .rollback-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .rollback-modal__aside {
    color: var(--text-muted);
    font-size: 0.75rem !important;
  }

  .rollback-modal__risk[data-risk="high"],
  .rollback-modal__risk[data-risk="critical"] {
    color: var(--error);
  }

  .rollback-modal__risk[data-risk="elevated"] {
    color: var(--warning);
  }

  .rollback-modal__notice--forbidden {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .rollback-modal__notice--forbidden h3 {
    color: var(--error);
  }

  .rollback-modal__notice--lock {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 45%, transparent);
  }

  .rollback-modal__notice--lock h3 {
    color: var(--warning);
  }

  .rollback-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .rollback-modal__notice--success h3 {
    color: var(--success);
  }

  .rollback-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .rollback-modal__notice--error h3 {
    color: var(--error);
  }

  .rollback-modal__notice code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
  }

  .rollback-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
