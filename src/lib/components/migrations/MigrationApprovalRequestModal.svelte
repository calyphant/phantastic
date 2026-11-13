<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    MigrationApprovalPolicyRiskLevel,
    MigrationApprovalRequestResponse,
    TeamsWorkspaceMember,
  } from "#lib/api/types.ts";
  import {
    createApprovalRequestModalState,
    type ApprovalRequestFetcher,
    type ApprovalRequestModalState,
    type ClassifyApprovalFailure,
  } from "#lib/stores/migrations/approval-request-modal-state.svelte.ts";

  interface Props {
    connectionId: string;
    migrationId: string;
    /** Human-readable migration label for the modal header. */
    migrationLabel: string;
    /** Version string (short id) for the modal subtitle. */
    migrationVersion: string;
    /** Risk level from the migration row, so the modal can echo the risk chip. */
    migrationRiskLevel?: MigrationApprovalPolicyRiskLevel | null;
    currentUserId: string;
    riskLevel: MigrationApprovalPolicyRiskLevel | null;
    members: readonly TeamsWorkspaceMember[];
    selfApprovalAllowed?: boolean;
    fetch: ApprovalRequestFetcher;
    classifyFailure: ClassifyApprovalFailure;
    onSuccess?: (request: MigrationApprovalRequestResponse) => void;
    onClose: () => void;
  }

  let {
    connectionId,
    migrationId,
    migrationLabel,
    migrationVersion,
    migrationRiskLevel = null,
    currentUserId,
    riskLevel,
    members,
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
  const initialRiskLevel = riskLevel;
  // svelte-ignore state_referenced_locally
  const initialMembers = members;
  // svelte-ignore state_referenced_locally
  const initialSelfApprovalAllowed = selfApprovalAllowed;
  // svelte-ignore state_referenced_locally
  const initialFetch = fetch;
  // svelte-ignore state_referenced_locally
  const initialClassify = classifyFailure;

  const state: ApprovalRequestModalState = createApprovalRequestModalState({
    connectionId: initialConnectionId,
    migrationId: initialMigrationId,
    currentUserId: initialCurrentUserId,
    riskLevel: initialRiskLevel,
    members: initialMembers,
    selfApprovalAllowed: initialSelfApprovalAllowed,
    fetch: initialFetch,
    classifyFailure: initialClassify,
    onSuccess: (req) => onSuccess?.(req),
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
  class="req-modal-backdrop"
  role="presentation"
  tabindex="-1"
  onclick={handleBackdrop}
  onkeydown={(e) => e.key === "Escape" && handleBackdrop()}
>
  <div
    class="req-modal"
    role="dialog"
    aria-modal="true"
    aria-labelledby="req-modal-title"
    tabindex="-1"
    onclick={(e) => e.stopPropagation()}
    onkeydown={(e) => e.stopPropagation()}
  >
    <header class="req-modal__header">
      <div>
        <span class="req-modal__eyebrow">Request approval</span>
        <h2 id="req-modal-title" class="req-modal__title">{migrationLabel}</h2>
        <p class="req-modal__subtitle">
          <code>{migrationVersion}</code>
          {#if migrationRiskLevel && migrationRiskLevel !== "normal" && migrationRiskLevel !== "safe"}
            <span class="req-modal__risk" data-risk={migrationRiskLevel}>
              risk: {migrationRiskLevel}
            </span>
          {/if}
        </p>
      </div>
      <button
        type="button"
        class="req-modal__close"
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

    <div class="req-modal__body">
      {#if state.snapshot.phase.kind === "success"}
        <section class="req-modal__notice req-modal__notice--success" role="status">
          <h3>Approval requested</h3>
          <p>The request is now pending review.</p>
        </section>
      {:else if state.snapshot.phase.kind === "not_required"}
        <section class="req-modal__notice req-modal__notice--info" role="status">
          <h3>Approval not required</h3>
          <p>
            Workspace policy does not require approval for this migration. You can apply it directly
            from the timeline.
          </p>
        </section>
      {:else if state.snapshot.phase.kind === "error"}
        <section class="req-modal__notice req-modal__notice--error" role="alert">
          <h3>Request failed</h3>
          <p>
            {typeof state.snapshot.phase.failure.error.detail === "string"
              ? state.snapshot.phase.failure.error.detail
              : state.snapshot.phase.failure.error.error}
          </p>
          {#if state.snapshot.phase.failureType === "reviewer_required"}
            <p class="req-modal__aside">This connection requires selecting a reviewer above.</p>
          {/if}
        </section>
      {:else}
        {#if state.snapshot.eligibilityBlocker}
          <section class="req-modal__notice req-modal__notice--warning" role="alert">
            <h3>No eligible reviewers</h3>
            <p>{state.snapshot.eligibilityBlocker}</p>
            <p class="req-modal__aside">
              Ask a workspace admin to add an eligible reviewer, or update the governance policy for
              this connection.
            </p>
          </section>
        {/if}

        <fieldset class="req-modal__field">
          <legend class="req-modal__legend">
            Reviewers <span class="req-modal__legend--optional">(optional — leave empty to notify all eligible reviewers)</span>
          </legend>
          {#if state.snapshot.eligibleReviewers.length === 0}
            <p class="req-modal__muted">No eligible reviewers.</p>
          {:else}
            <div class="req-modal__reviewer-list">
              {#each state.snapshot.eligibleReviewers as member (member.user_id)}
                <label class="req-modal__reviewer">
                  <input
                    type="checkbox"
                    checked={state.snapshot.reviewerIds.includes(member.user_id)}
                    onchange={() => state.toggleReviewer(member.user_id)}
                  />
                  <span class="req-modal__reviewer-name">{member.name}</span>
                  <span class="req-modal__reviewer-role">{member.role}</span>
                </label>
              {/each}
            </div>
          {/if}
        </fieldset>

        <label class="req-modal__field">
          <span class="req-modal__legend">Reason</span>
          <textarea
            class="req-modal__textarea"
            rows="3"
            placeholder="Why does this migration need review?"
            value={state.snapshot.reason}
            oninput={(e) => state.setReason((e.currentTarget as HTMLTextAreaElement).value)}
          ></textarea>
        </label>

        <label class="req-modal__field">
          <span class="req-modal__legend req-modal__legend--optional">Expires (optional)</span>
          <input
            class="req-modal__input"
            type="datetime-local"
            oninput={(e) => {
              const v = (e.currentTarget as HTMLInputElement).value;
              state.setExpiresAt(v ? new Date(v).toISOString() : null);
            }}
          />
        </label>
      {/if}
    </div>

    <footer class="req-modal__footer">
      {#if state.snapshot.phase.kind === "success" || state.snapshot.phase.kind === "not_required"}
        <button type="button" class="btn btn-primary" onclick={onClose}>Done</button>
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
          class="btn btn-primary"
          disabled={!state.canSubmit}
          onclick={() => state.submit()}
        >
          {#if state.snapshot.phase.kind === "submitting"}
            Requesting…
          {:else}
            Send request
          {/if}
        </button>
      {/if}
    </footer>
  </div>
</div>

<style>
  .req-modal-backdrop {
    position: fixed;
    inset: 0;
    background: color-mix(in oklab, black 42%, transparent);
    backdrop-filter: blur(3px);
    z-index: var(--z-modal);
    display: grid;
    place-items: end;
    padding: 1.25rem;
  }

  .req-modal {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-xl, 14px);
    box-shadow: var(--shadow-xl, 0 20px 40px -20px rgba(0, 0, 0, 0.35));
    width: min(560px, calc(100dvw - 2.5rem));
    max-height: calc(100dvh - 2.5rem);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    animation: req-in 180ms cubic-bezier(0.2, 0.9, 0.3, 1);
    transform-origin: bottom right;
  }

  @keyframes req-in {
    from {
      opacity: 0;
      transform: translateY(6px) scale(0.98);
    }
    to {
      opacity: 1;
      transform: translateY(0) scale(1);
    }
  }

  .req-modal__header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 0.75rem;
    padding: 1rem 1.125rem 0.75rem;
    border-bottom: 1px solid var(--border);
  }

  .req-modal__eyebrow {
    display: inline-block;
    font-size: 0.6875rem;
    font-weight: 700;
    letter-spacing: 0.1em;
    text-transform: uppercase;
    color: var(--brand, var(--text-muted));
    margin-bottom: 0.125rem;
  }

  .req-modal__title {
    margin: 0;
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.01em;
  }

  .req-modal__subtitle {
    margin: 0.25rem 0 0;
    display: flex;
    gap: 0.5rem;
    align-items: center;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .req-modal__subtitle code {
    font-family: var(--font-mono);
    font-size: 0.7rem;
    color: var(--text-muted);
  }

  .req-modal__risk[data-risk="destructive"],
  .req-modal__risk[data-risk="security_sensitive"] {
    color: var(--error);
  }

  .req-modal__risk[data-risk="risky"] {
    color: var(--warning);
  }

  .req-modal__close {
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

  .req-modal__close:hover:not(:disabled) {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .req-modal__close:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .req-modal__body {
    padding: 1rem 1.125rem;
    overflow-y: auto;
    display: grid;
    gap: 0.75rem;
  }

  .req-modal__field {
    display: grid;
    gap: 0.375rem;
    border: none;
    padding: 0;
    margin: 0;
  }

  .req-modal__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .req-modal__legend--optional {
    font-weight: 500;
    color: var(--text-muted);
  }

  .req-modal__textarea,
  .req-modal__input {
    font: inherit;
    padding: 0.5rem 0.625rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
    resize: vertical;
  }

  .req-modal__reviewer-list {
    display: grid;
    gap: 0.25rem;
    padding: 0.375rem;
    border: 1px solid var(--border);
    border-radius: 6px;
    max-height: 180px;
    overflow-y: auto;
  }

  .req-modal__reviewer {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.25rem 0.375rem;
    font-size: 0.8125rem;
    cursor: pointer;
    border-radius: 4px;
  }

  .req-modal__reviewer:hover {
    background: var(--surface-subtle);
  }

  .req-modal__reviewer-name {
    font-weight: 500;
    color: var(--text-primary);
    flex: 1;
  }

  .req-modal__reviewer-role {
    font-size: 0.6875rem;
    padding: 1px 5px;
    border-radius: 3px;
    background: var(--surface-subtle);
    color: var(--text-muted);
    border: 1px solid var(--border);
  }

  .req-modal__muted {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .req-modal__notice {
    padding: 0.75rem 0.875rem;
    border-radius: 8px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
  }

  .req-modal__notice h3 {
    margin: 0 0 0.375rem;
    font-size: 0.875rem;
    color: var(--text-primary);
  }

  .req-modal__notice p {
    margin: 0.25rem 0 0;
    font-size: 0.8125rem;
    line-height: 1.5;
    color: var(--text-secondary);
  }

  .req-modal__aside {
    color: var(--text-muted);
    font-size: 0.75rem !important;
  }

  .req-modal__notice--success {
    background: color-mix(in oklab, var(--success) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
  }
  .req-modal__notice--success h3 {
    color: var(--success);
  }

  .req-modal__notice--info {
    background: color-mix(in oklab, var(--info, var(--brand)) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--info, var(--brand)) 40%, transparent);
  }

  .req-modal__notice--warning {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: color-mix(in oklab, var(--warning) 45%, transparent);
  }
  .req-modal__notice--warning h3 {
    color: var(--warning);
  }

  .req-modal__notice--error {
    background: color-mix(in oklab, var(--error) 6%, var(--surface));
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
  }
  .req-modal__notice--error h3 {
    color: var(--error);
  }

  .req-modal__footer {
    padding: 0.75rem 1.125rem;
    border-top: 1px solid var(--border);
    display: flex;
    justify-content: flex-end;
    gap: 0.5rem;
  }
</style>
