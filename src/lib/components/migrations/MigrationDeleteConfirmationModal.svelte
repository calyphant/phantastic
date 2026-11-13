<script lang="ts">
  import { onDestroy } from "svelte";
  import type { MigrationResponse } from "#lib/api/types.ts";
  import {
    createDeleteConfirmationState,
    type ClassifyFailure,
    type DeleteConfirmationState,
    type DeleteFetcher,
  } from "#lib/stores/migrations/delete-confirmation-state.svelte.ts";

  interface Props {
    connectionId: string;
    migration: MigrationResponse;
    fetch: DeleteFetcher;
    classifyFailure: ClassifyFailure;
    onSuccess?: (migrationId: string) => void;
    onClose: () => void;
  }

  let { connectionId, migration, fetch, classifyFailure, onSuccess, onClose }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialMigration = migration;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const state: DeleteConfirmationState = createDeleteConfirmationState({
    connectionId: initialConnectionId,
    migration: initialMigration,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    onSuccess: (id) => onSuccess?.(id),
  });

  onDestroy(() => state.dispose());

  // DELETE returns 400 on applied migrations — the row-action matrix hides
  // Delete there, but the modal is also opened from the details page, so it
  // guards itself: applied shows a blocked notice with the rollback path
  // instead of a confirm button that could only 400.
  const isApplied = $derived(
    migration.applied || (migration.derived_status ?? migration.status) === "applied"
  );

  function handleBackdrop(): void {
    handleCancel();
  }

  function handleCancel(): void {
    state.cancel();
    onClose();
  }
</script>

<div
  class="delete-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="delete-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="delete-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="delete-modal__header">
      <div>
        <span class="delete-modal__eyebrow">Delete migration</span>
        <h2 id="delete-modal-title" class="delete-modal__title">{migration.label}</h2>
        <p class="delete-modal__subtitle">
          <code>{migration.version}</code>
        </p>
      </div>
      <button
        type="button"
        class="delete-modal__close"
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

    <div class="delete-modal__body">
      {#if state.snapshot.phase.kind === "success"}
        <section class="delete-modal__notice delete-modal__notice--success" role="status">
          <h3>Migration deleted</h3>
          <p>
            <code>{migration.label}</code> has been removed from the timeline.
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "error"}
        <section class="delete-modal__notice delete-modal__notice--error" role="alert">
          <h3>Delete failed</h3>
          <p>
            {typeof state.snapshot.phase.failure.error.detail === "string"
              ? state.snapshot.phase.failure.error.detail
              : state.snapshot.phase.failure.error.error}
          </p>
          {#if state.snapshot.phase.failureType === "concurrent_state_transition_conflict"}
            <p class="delete-modal__aside">
              The migration changed since this modal opened. Close and refresh the timeline before
              trying again.
            </p>
          {:else if state.snapshot.phase.failureType === "apply_lock_contention"}
            <p class="delete-modal__aside">
              Another apply or rollback is holding the connection lock. Retry once it clears.
            </p>
          {:else if state.snapshot.phase.failure.meta.status === 400}
            <p class="delete-modal__aside">
              This migration is applied — roll it back before deleting.
            </p>
          {/if}
          {#if state.snapshot.phase.failure.error.request_id}
            <p class="delete-modal__aside">
              Request id <code>{state.snapshot.phase.failure.error.request_id}</code>
            </p>
          {/if}
        </section>
      {:else if isApplied}
        <section class="delete-modal__warning" role="status">
          <h3>Can't delete an applied migration</h3>
          <p>
            <code>{migration.version}</code> is applied to the database. Roll it back first —
            applied migrations must be rolled back before deletion.
          </p>
        </section>
      {:else}
        <section class="delete-modal__warning" role="status">
          <h3>This removes the migration from the timeline</h3>
          <p>
            The record is deleted from the connection's migration history. The database itself is
            not touched — only the migration entry goes away.
          </p>
          {#if migration.has_conflict}
            <p class="delete-modal__aside">
              This migration is marked as in conflict. Deleting it will also drop any conflict
              annotations tied to this row.
            </p>
          {/if}
        </section>
      {/if}
    </div>

    <footer class="delete-modal__footer">
      {#if state.snapshot.phase.kind === "success" || (isApplied && state.snapshot.phase.kind !== "error")}
        {#if state.snapshot.phase.kind === "success"}
          <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
        {:else}
          <button type="button" class="btn btn-secondary" onclick={handleCancel}>Close</button>
        {/if}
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
            Deleting…
          {:else}
            Delete migration
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .delete-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: end;
    padding: 1.25rem;
  }

  .delete-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(480px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: delete-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom right;
  }

  @keyframes delete-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .delete-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .delete-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--error, var(--text-muted));
    margin-bottom: 0.125rem;
  }

  .delete-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .delete-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .delete-modal__subtitle code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--text-muted);
  }

  .delete-modal__close {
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

  .delete-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .delete-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .delete-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }

  .delete-modal__warning,
  .delete-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: var(--radius-md, 8px);
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .delete-modal__warning h3,
  .delete-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }

  .delete-modal__warning p,
  .delete-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .delete-modal__aside {
    color: var(--text-muted);
    font-size: 0.75rem !important;
  }

  .delete-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }

  .delete-modal__notice--success h3 {
    color: var(--success);
  }

  .delete-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }

  .delete-modal__notice--error h3 {
    color: var(--error);
  }

  .delete-modal__notice code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
  }

  .delete-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
