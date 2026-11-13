<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    MigrationApprovalRequestResponse,
    MigrationApprovalStatusResponse,
  } from "#lib/api/types.ts";
  import {
    createApprovalReviewModalState,
    type ApprovalReviewFetcher,
    type ApprovalReviewModalState,
    type ClassifyApprovalFailure,
  } from "#lib/stores/migrations/approval-review-modal-state.svelte.ts";

  interface Props {
    connectionId: string;
    migrationId: string;
    currentUserId: string;
    request: MigrationApprovalRequestResponse;
    selfApprovalAllowed?: boolean;
    fetch: ApprovalReviewFetcher;
    classifyFailure: ClassifyApprovalFailure;
    onSuccess?: (status: MigrationApprovalStatusResponse) => void;
    onClose: () => void;
  }

  let {
    connectionId,
    migrationId,
    currentUserId,
    request,
    selfApprovalAllowed = false,
    fetch,
    classifyFailure,
    onSuccess,
    onClose,
  }: Props = $props();

  // svelte-ignore state_referenced_locally
  const initialConnectionId = connectionId;
  // svelte-ignore state_referenced_locally
  const initialMigrationId = migrationId;
  // svelte-ignore state_referenced_locally
  const initialCurrentUserId = currentUserId;
  // svelte-ignore state_referenced_locally
  const initialRequest = request;
  // svelte-ignore state_referenced_locally
  const initialSelfApprovalAllowed = selfApprovalAllowed;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const state: ApprovalReviewModalState = createApprovalReviewModalState({
    connectionId: initialConnectionId,
    migrationId: initialMigrationId,
    currentUserId: initialCurrentUserId,
    request: initialRequest,
    selfApprovalAllowed: initialSelfApprovalAllowed,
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
  class="rev-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="rev-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="rev-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="rev-modal__header">
      <div>
        <span class="rev-modal__eyebrow">Submit review</span>
        <h2 id="rev-modal-title" class="rev-modal__title">Review approval request</h2>
        <p class="rev-modal__subtitle">Requested reason: <em>"{request.reason}"</em></p>
      </div>
      <button
        type="button"
        class="rev-modal__close"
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

    <div class="rev-modal__body">
      {#if state.snapshot.phase.kind === "success"}
        <section class="rev-modal__notice rev-modal__notice--success" role="status">
          <h3>Review submitted</h3>
          <p>
            The request is now <strong>{state.snapshot.phase.status.status}</strong>
            ({state.snapshot.phase.status.received_approvals}/{state.snapshot.phase.status
              .required_approvals}
            approvals).
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "self_review_forbidden"}
        <section class="rev-modal__notice rev-modal__notice--warning" role="alert">
          <h3>You can't review your own request</h3>
          <p>
            Workspace policy does not allow self-approval. Ask another reviewer with the required
            role to approve or reject this request.
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "duplicate_review"}
        <section class="rev-modal__notice rev-modal__notice--warning" role="status">
          <h3>You've already reviewed this request</h3>
          <p>
            Only one decision per reviewer. Your existing decision stays in effect; changes require
            a new approval request.
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "already_resolved"}
        <section class="rev-modal__notice rev-modal__notice--info" role="status">
          <h3>This request is closed</h3>
          <p>
            The request is <strong>{state.snapshot.phase.status}</strong> — it can no longer accept reviews.
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "error"}
        <section class="rev-modal__notice rev-modal__notice--error" role="alert">
          <h3>Review failed</h3>
          <p>
            {typeof state.snapshot.phase.failure.error.detail === "string"
              ? state.snapshot.phase.failure.error.detail
              : state.snapshot.phase.failure.error.error}
          </p>
          {#if state.snapshot.phase.failureType === "rejection_comment_required"}
            <p class="rev-modal__aside">Add a rejection reason below and try again.</p>
          {:else if state.snapshot.phase.failureType === "expired_approval_request"}
            <p class="rev-modal__aside">
              This request has expired. Ask the requester to create a new one.
            </p>
          {/if}
        </section>
      {:else}
        <fieldset class="rev-modal__field">
          <legend class="rev-modal__legend">Decision</legend>
          <div class="rev-modal__decision">
            <label class="rev-modal__radio">
              <input
                type="radio"
                name="decision"
                value="approved"
                checked={state.snapshot.decision === "approved"}
                onchange={() => state.setDecision("approved")}
              />
              <span>Approve</span>
            </label>
            <label class="rev-modal__radio">
              <input
                type="radio"
                name="decision"
                value="rejected"
                checked={state.snapshot.decision === "rejected"}
                onchange={() => state.setDecision("rejected")}
              />
              <span>Reject</span>
            </label>
          </div>
        </fieldset>

        <label class="rev-modal__field">
          <span class="rev-modal__legend">
            Comment
            {#if state.snapshot.decision === "rejected"}
              <em class="rev-modal__required">(required for rejection)</em>
            {:else}
              <em class="rev-modal__optional">(optional)</em>
            {/if}
          </span>
          <textarea
            class="rev-modal__textarea"
            rows="3"
            placeholder={state.snapshot.decision === "rejected"
              ? "Why are you rejecting this?"
              : "Optional note for the requester…"}
            value={state.snapshot.comment}
            oninput={(e) => state.setComment((e.currentTarget as HTMLTextAreaElement).value)}
          ></textarea>
        </label>
      {/if}
    </div>

    <footer class="rev-modal__footer">
      {#if state.snapshot.phase.kind === "success" || state.snapshot.phase.kind === "already_resolved" || state.snapshot.phase.kind === "duplicate_review" || state.snapshot.phase.kind === "self_review_forbidden"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Close</button>
      {:else}
        <button
          type="button"
          class="btn btn-ghost"
          onclick={handleCancel}
          disabled={state.snapshot.phase.kind === "submitting"}
        >
          Cancel
        </button>
        <button
          type="button"
          class={state.snapshot.decision === "rejected" ? "btn btn-danger" : "btn btn-primary"}
          disabled={!state.canSubmit}
          onclick={() => state.submit()}
        >
          {#if state.snapshot.phase.kind === "submitting"}
            Submitting…
          {:else if state.snapshot.decision === "approved"}
            Approve
          {:else}
            Reject
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .rev-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: end;
    padding: 1.25rem;
  }

  .rev-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(520px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: rev-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom right;
  }

  @keyframes rev-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .rev-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .rev-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
    margin-bottom: 0.125rem;
  }

  .rev-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .rev-modal__subtitle {
    margin: 0.25rem 0 0;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .rev-modal__close {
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

  .rev-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .rev-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .rev-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }

  .rev-modal__field {
    display: grid;
    gap: 0.375rem;
    border: none;
    padding: 0;
    margin: 0;
  }

  .rev-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .rev-modal__required {
    color: var(--error);
    font-style: normal;
    font-weight: 500;
  }

  .rev-modal__optional {
    color: var(--text-muted);
    font-style: normal;
    font-weight: 400;
  }

  .rev-modal__decision {
    display: flex;
    gap: 1rem;
  }

  .rev-modal__radio {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.875rem;
    cursor: pointer;
  }

  .rev-modal__textarea {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
    resize: vertical;
  }

  .rev-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .rev-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }

  .rev-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .rev-modal__aside {
    color: var(--text-muted);
    font-size: 0.75rem !important;
  }

  .rev-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .rev-modal__notice--success h3 {
    color: var(--success);
  }

  .rev-modal__notice--info {
    background: color-mix(in oklab, var(--info, var(--brand)) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--info, var(--brand)) 40%, transparent);
  }

  .rev-modal__notice--warning {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 45%, transparent);
  }
  .rev-modal__notice--warning h3 {
    color: var(--warning);
  }

  .rev-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .rev-modal__notice--error h3 {
    color: var(--error);
  }

  .rev-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
