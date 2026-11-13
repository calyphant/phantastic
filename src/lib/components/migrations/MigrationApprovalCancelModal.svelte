<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    MigrationApprovalRequestResponse,
    MigrationApprovalStatusResponse,
  } from "#lib/api/types.ts";
  import {
    createApprovalCancelModalState,
    type ApprovalCancelFetcher,
    type ApprovalCancelModalState,
    type ClassifyApprovalFailure,
  } from "#lib/stores/migrations/approval-cancel-modal-state.svelte.ts";

  interface Props {
    connectionId: string;
    migrationId: string;
    request: MigrationApprovalRequestResponse;
    fetch: ApprovalCancelFetcher;
    classifyFailure: ClassifyApprovalFailure;
    onSuccess?: (status: MigrationApprovalStatusResponse) => void;
    onClose: () => void;
  }

  let { connectionId, migrationId, request, fetch, classifyFailure, onSuccess, onClose }: Props =
    $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialMigrationId = migrationId;
  // svelte-ignore state_referenced_locally
  const initialRequest = request;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const state: ApprovalCancelModalState = createApprovalCancelModalState({
    connectionId: initialConnectionId,
    migrationId: initialMigrationId,
    request: initialRequest,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    onSuccess: (status) => onSuccess?.(status),
  });

  onDestroy(() => state.dispose());

  function handleBackdrop(): void {
    if (state.snapshot.phase.kind === "submitting") return;
    handleCancel();
  }

  function handleCancel(): void {
    state.cancel();
    onClose();
  }
</script>

<div
  class="cxl-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="cxl-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cxl-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="cxl-modal__header">
      <div>
        <span class="cxl-modal__eyebrow">Cancel approval request</span>
        <h2 id="cxl-modal-title" class="cxl-modal__title">Withdraw request?</h2>
        <p class="cxl-modal__subtitle">
          Requested: <em>"{request.reason}"</em>
        </p>
      </div>
      <button
        type="button"
        class="cxl-modal__close"
        onclick={handleCancel}
        aria-label="Close"
        disabled={state.snapshot.phase.kind === "submitting"}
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

    <div class="cxl-modal__body">
      {#if state.snapshot.phase.kind === "success"}
        <section class="cxl-modal__notice cxl-modal__notice--success" role="status">
          <h3>Request cancelled</h3>
          <p>The approval request is now closed. Reviewers can no longer act on it.</p>
        </section>
      {:else if state.snapshot.phase.kind === "already_resolved"}
        <section class="cxl-modal__notice cxl-modal__notice--info" role="status">
          <h3>Already closed</h3>
          <p>
            The request is <strong>{state.snapshot.phase.status}</strong>. No cancellation is
            needed.
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "error"}
        <section class="cxl-modal__notice cxl-modal__notice--error" role="alert">
          <h3>Cancel failed</h3>
          <p>
            {typeof state.snapshot.phase.failure.error.detail === "string"
              ? state.snapshot.phase.failure.error.detail
              : state.snapshot.phase.failure.error.error}
          </p>
        </section>
      {:else}
        <section class="cxl-modal__warning" role="status">
          <h3>This ends the review workflow</h3>
          <p>
            Reviewers will not be prompted again. If you still need approval later, request a new
            one from the migration detail panel.
          </p>
        </section>

        <label class="cxl-modal__field">
          <span class="cxl-modal__legend">Reason (required)</span>
          <textarea
            class="cxl-modal__textarea"
            rows="3"
            placeholder="Why are you cancelling this request?"
            value={state.snapshot.reason}
            oninput={(e) => state.setReason((e.currentTarget as HTMLTextAreaElement).value)}
          ></textarea>
        </label>
      {/if}
    </div>

    <footer class="cxl-modal__footer">
      {#if state.snapshot.phase.kind === "success" || state.snapshot.phase.kind === "already_resolved"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Close</button>
      {:else}
        <button
          type="button"
          class="btn btn-ghost"
          onclick={handleCancel}
          disabled={state.snapshot.phase.kind === "submitting"}
        >
          Keep request
        </button>
        <button
          type="button"
          class="btn btn-danger"
          disabled={!state.canSubmit}
          onclick={() => state.submit()}
        >
          {#if state.snapshot.phase.kind === "submitting"}
            Cancelling…
          {:else}
            Cancel request
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .cxl-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: end;
    padding: 1.25rem;
  }

  .cxl-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(480px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: cxl-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom right;
  }

  @keyframes cxl-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .cxl-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .cxl-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--warning, var(--text-muted));
    margin-bottom: 0.125rem;
  }

  .cxl-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .cxl-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .cxl-modal__close {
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

  .cxl-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .cxl-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .cxl-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }

  .cxl-modal__warning,
  .cxl-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .cxl-modal__warning h3,
  .cxl-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }

  .cxl-modal__warning p,
  .cxl-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .cxl-modal__field {
    display: grid;
    gap: 0.375rem;
  }

  .cxl-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .cxl-modal__textarea {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
    resize: vertical;
  }

  .cxl-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .cxl-modal__notice--success h3 {
    color: var(--success);
  }

  .cxl-modal__notice--info {
    background: color-mix(in oklab, var(--info, var(--brand)) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--info, var(--brand)) 40%, transparent);
  }

  .cxl-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .cxl-modal__notice--error h3 {
    color: var(--error);
  }

  .cxl-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
