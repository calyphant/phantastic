<script lang="ts">
  import { onDestroy } from "svelte";
  import type {
    ApiFailure,
    ApiResult,
    MigrationApprovalPolicyRiskLevel,
    MigrationApprovalRequest,
    MigrationApprovalRequestResponse,
    MigrationApprovalStatusResponse,
    TeamsWorkspaceMember,
  } from "$lib/api/types";
  import {
    createApprovalWidgetState,
    statusLabel,
    isTerminalStatus,
    type ApprovalWidgetFetchers,
  } from "$lib/stores/migrations/approval-widget-state.svelte";
  import type { MigrationRecoveryKey } from "$lib/stores/migrations/failure-recovery";
  import MigrationApprovalRequestModal from "./MigrationApprovalRequestModal.svelte";

  interface Props {
    connectionId: string;
    migrationId: string;
    currentUserId: string;
    riskLevel: MigrationApprovalPolicyRiskLevel | null;
    fetchers: ApprovalWidgetFetchers;
    selfApprovalAllowed?: boolean;
    members?: readonly TeamsWorkspaceMember[];
    /**
     * Required to route the Request Approval flow through the shared modal
     * (§ 4.3 row 12 primary owner). Without a classifier the widget can still
     * render status/review/cancel but the "Request approval" button stays
     * disabled so submissions never bypass the classifier.
     */
    classifyFailure?: (failure: ApiFailure) => MigrationRecoveryKey | "not_found";
    /** Optional migration metadata for the request modal header. */
    migrationLabel?: string;
    migrationVersion?: string;
    onStatusChange?: (status: MigrationApprovalStatusResponse) => void;
    onError?: (err: unknown) => void;
  }

  let {
    connectionId,
    migrationId,
    currentUserId,
    riskLevel,
    fetchers,
    selfApprovalAllowed = false,
    members = [],
    classifyFailure,
    migrationLabel,
    migrationVersion,
    onStatusChange,
    onError,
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
  const initialFetchers = fetchers;
  // svelte-ignore state_referenced_locally
  const initialSelfApprovalAllowed = selfApprovalAllowed;
  // svelte-ignore state_referenced_locally
  const initialMembers = members;
  // svelte-ignore state_referenced_locally
  const initialOnStatusChange = onStatusChange;
  // svelte-ignore state_referenced_locally
  const initialOnError = onError;

  const widgetState = createApprovalWidgetState({
    connectionId: initialConnectionId,
    migrationId: initialMigrationId,
    currentUserId: initialCurrentUserId,
    riskLevel: initialRiskLevel,
    fetchers: initialFetchers,
    selfApprovalAllowed: initialSelfApprovalAllowed,
    members: initialMembers,
    onStatusChange: initialOnStatusChange,
    onError: initialOnError,
  });

  widgetState.loadStatus();
  widgetState.loadComments();

  onDestroy(() => widgetState.dispose());

  let reviewComment = $state("");
  let reviewDecision = $state<"approved" | "rejected">("approved");
  let cancelReason = $state("");
  let newComment = $state("");
  let requestModalOpen = $state(false);

  async function handleSubmitReview() {
    await widgetState.submitReview(reviewDecision, reviewComment || undefined);
    if (widgetState.snapshot.reviewSubmit.kind === "success") {
      reviewComment = "";
    }
  }

  async function handleSubmitCancel() {
    await widgetState.submitCancel(cancelReason);
    if (widgetState.snapshot.cancelSubmit.kind === "success") {
      cancelReason = "";
    }
  }

  async function handleSubmitComment() {
    if (!newComment.trim()) return;
    await widgetState.submitComment(newComment);
    if (widgetState.snapshot.commentSubmit.kind === "success") {
      newComment = "";
    }
  }

  function openRequestModal() {
    requestModalOpen = true;
  }

  function closeRequestModal() {
    requestModalOpen = false;
  }

  function handleRequestSuccess(_req: MigrationApprovalRequestResponse) {
    // Refresh status so the widget rerenders from "missing" to "pending" with
    // the reviewer decisions the request created. The modal shows its own
    // success confirmation; closing is user-driven from that view.
    widgetState.loadStatus();
  }

  // Modal fetcher adapts the widget's fetcher signature (no signal) to the
  // modal's (with signal). The signal is honored best-effort: an aborted
  // request throws so the modal's controller sees an AbortError.
  const requestModalFetch = async (
    connId: string,
    migId: string,
    body: MigrationApprovalRequest,
    signal: AbortSignal
  ): Promise<ApiResult<MigrationApprovalRequestResponse>> => {
    const result = await fetchers.createApprovalRequest(connId, migId, body);
    if (signal.aborted) throw new DOMException("aborted", "AbortError");
    return result;
  };
</script>

<section class="approval-widget" aria-label="Approval">
  {#if widgetState.snapshot.approvalStatus.status === "loading"}
    <p class="approval-widget__hint">Loading approval status…</p>
  {:else if widgetState.snapshot.approvalStatus.status === "error"}
    <p class="approval-widget__error">{widgetState.snapshot.approvalStatus.message}</p>
  {:else if widgetState.snapshot.approvalStatus.status === "loaded"}
    {@const data = widgetState.snapshot.approvalStatus.data}
    {@const terminal = isTerminalStatus(data.status)}

    <div class="approval-widget__status-bar">
      <span class="approval-widget__badge approval-widget__badge--{data.status}" role="status">
        {statusLabel(data.status)}
      </span>
      {#if data.approval_required}
        <span class="approval-widget__count">
          {data.received_approvals} / {data.required_approvals} approvals
        </span>
      {/if}
    </div>

    {#if data.rejection_reason}
      <p class="approval-widget__rejection">
        <strong>Rejection reason:</strong>
        {data.rejection_reason}
      </p>
    {/if}

    {#if data.expires_at}
      <p class="approval-widget__expiry">
        Expires: {new Date(data.expires_at).toLocaleString()}
      </p>
    {/if}

    {#if data.reviewers.length > 0}
      <ul class="approval-widget__reviewer-list" aria-label="Reviewer decisions">
        {#each data.reviewers as reviewer (reviewer.id)}
          <li class="approval-widget__reviewer-decision">
            <span
              class="approval-widget__reviewer-badge approval-widget__reviewer-badge--{reviewer.decision}"
            >
              {reviewer.decision === "approved" ? "Approved" : "Rejected"}
            </span>
            <span class="approval-widget__reviewer-id">{reviewer.reviewer_id}</span>
            {#if reviewer.comment}
              <span class="approval-widget__reviewer-comment">"{reviewer.comment}"</span>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}

    <!-- Blockers -->
    {#if widgetState.blockers.selfApproval}
      <p class="approval-widget__blocker" role="alert">
        Self-approval is not allowed. Another reviewer must approve this migration.
      </p>
    {/if}

    {#if widgetState.blockers.duplicateReview}
      <p class="approval-widget__blocker" role="alert">
        You have already submitted a review for this request.
      </p>
    {/if}

    <!-- Request controls — launch the shared modal (§ 4.3 row 12 primary owner). -->
    {#if data.status === "missing"}
      <div class="approval-widget__section">
        <h4 class="approval-widget__heading">Request Approval</h4>

        {#if widgetState.blockers.emptyEligibleList}
          <p class="approval-widget__blocker" role="alert">
            {widgetState.snapshot.eligibilityBlocker}
          </p>
        {:else if !classifyFailure}
          <p class="approval-widget__hint">
            Request approval is unavailable in this context (missing failure classifier).
          </p>
        {:else}
          <button
            type="button"
            class="approval-widget__btn approval-widget__btn--primary"
            onclick={openRequestModal}
          >
            Request approval…
          </button>
        {/if}
      </div>
    {/if}

    <!-- Review controls — only for "pending" when user can review -->
    {#if data.status === "pending" && !widgetState.blockers.selfApproval && !widgetState.blockers.duplicateReview}
      <div class="approval-widget__section">
        <h4 class="approval-widget__heading">Submit Review</h4>

        <div class="approval-widget__radio-group">
          <label class="approval-widget__radio-option">
            <input type="radio" bind:group={reviewDecision} value="approved" />
            Approve
          </label>
          <label class="approval-widget__radio-option">
            <input type="radio" bind:group={reviewDecision} value="rejected" />
            Reject
          </label>
        </div>

        <label class="approval-widget__field">
          <span>Comment {reviewDecision === "rejected" ? "(required)" : "(optional)"}</span>
          <textarea
            class="approval-widget__textarea"
            bind:value={reviewComment}
            placeholder={reviewDecision === "rejected"
              ? "Reason for rejection…"
              : "Optional comment…"}
            rows="2"></textarea>
        </label>

        <button
          type="button"
          class="approval-widget__btn approval-widget__btn--primary"
          disabled={widgetState.snapshot.reviewSubmit.kind === "submitting" ||
            (reviewDecision === "rejected" && !reviewComment.trim())}
          onclick={handleSubmitReview}
        >
          {#if widgetState.snapshot.reviewSubmit.kind === "submitting"}
            Submitting…
          {:else}
            Submit {reviewDecision === "approved" ? "approval" : "rejection"}
          {/if}
        </button>

        {#if widgetState.snapshot.reviewSubmit.kind === "error"}
          <p class="approval-widget__error">
            {widgetState.snapshot.reviewSubmit.message}
          </p>
        {/if}
      </div>
    {/if}

    <!-- Cancel controls — only for pending requests -->
    {#if data.status === "pending"}
      <div class="approval-widget__section">
        <h4 class="approval-widget__heading">Cancel Request</h4>

        <label class="approval-widget__field">
          <span>Reason</span>
          <textarea
            class="approval-widget__textarea"
            bind:value={cancelReason}
            placeholder="Reason for cancellation…"
            rows="2"></textarea>
        </label>

        <button
          type="button"
          class="approval-widget__btn approval-widget__btn--danger"
          disabled={widgetState.snapshot.cancelSubmit.kind === "submitting" || !cancelReason.trim()}
          onclick={handleSubmitCancel}
        >
          {#if widgetState.snapshot.cancelSubmit.kind === "submitting"}
            Cancelling…
          {:else}
            Cancel request
          {/if}
        </button>

        {#if widgetState.snapshot.cancelSubmit.kind === "error"}
          <p class="approval-widget__error">{widgetState.snapshot.cancelSubmit.message}</p>
        {/if}
      </div>
    {/if}

    <!-- Comment thread — available when a request exists (not missing/not_required) -->
    {#if data.status !== "missing" && data.status !== "not_required"}
      <div class="approval-widget__section">
        <h4 class="approval-widget__heading">Comments</h4>

        {#if widgetState.snapshot.comments.status === "loading"}
          <p class="approval-widget__hint">Loading comments…</p>
        {:else if widgetState.snapshot.comments.status === "error"}
          <p class="approval-widget__error">{widgetState.snapshot.comments.message}</p>
        {:else if widgetState.snapshot.comments.status === "loaded"}
          {#if widgetState.snapshot.comments.data.length === 0}
            <p class="approval-widget__hint">No comments yet.</p>
          {:else}
            <ul class="approval-widget__comment-list">
              {#each widgetState.snapshot.comments.data as comment (comment.id)}
                <li class="approval-widget__comment">
                  <span class="approval-widget__comment-author"
                    >{comment.author_id ?? "System"}</span
                  >
                  <span class="approval-widget__comment-time">
                    {new Date(comment.created_at).toLocaleString()}
                  </span>
                  <p class="approval-widget__comment-body">{comment.comment}</p>
                </li>
              {/each}
            </ul>
            {#if widgetState.snapshot.commentsTotal !== null && widgetState.snapshot.comments.data.length < widgetState.snapshot.commentsTotal}
              <button
                type="button"
                class="approval-widget__btn"
                disabled={widgetState.snapshot.commentsLoadingMore}
                onclick={() => widgetState.loadMoreComments()}
              >
                {widgetState.snapshot.commentsLoadingMore ? "Loading…" : "Load more comments"}
              </button>
            {/if}
          {/if}

          {#if !terminal}
            <div class="approval-widget__comment-form">
              <textarea
                class="approval-widget__textarea"
                bind:value={newComment}
                placeholder="Add a comment…"
                rows="2"></textarea>
              <button
                type="button"
                class="approval-widget__btn"
                disabled={widgetState.snapshot.commentSubmit.kind === "submitting" ||
                  !newComment.trim()}
                onclick={handleSubmitComment}
              >
                {#if widgetState.snapshot.commentSubmit.kind === "submitting"}
                  Posting…
                {:else}
                  Post comment
                {/if}
              </button>
              {#if widgetState.snapshot.commentSubmit.kind === "error"}
                <p class="approval-widget__error">{widgetState.snapshot.commentSubmit.message}</p>
              {/if}
            </div>
          {/if}
        {/if}
      </div>
    {/if}
  {:else}
    <!-- idle — auto-loads on mount, this branch is transient -->
    <p class="approval-widget__hint">Approval status not loaded.</p>
  {/if}
</section>

{#if requestModalOpen && classifyFailure}
  <MigrationApprovalRequestModal
    {connectionId}
    {migrationId}
    migrationLabel={migrationLabel ?? migrationId}
    migrationVersion={migrationVersion ?? ""}
    migrationRiskLevel={riskLevel}
    {currentUserId}
    {riskLevel}
    {members}
    {selfApprovalAllowed}
    fetch={requestModalFetch}
    {classifyFailure}
    onSuccess={handleRequestSuccess}
    onClose={closeRequestModal}
  />
{/if}

<style>
  .approval-widget {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .approval-widget__status-bar {
    display: flex;
    align-items: center;
    gap: 0.625rem;
  }

  .approval-widget__badge {
    display: inline-block;
    padding: 0.125rem 0.5rem;
    border-radius: 0.25rem;
    font-size: 0.75rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.025em;
  }

  .approval-widget__badge--pending {
    background: var(--color-warning-subtle, #fef3c7);
    color: var(--color-warning-text, #92400e);
  }
  .approval-widget__badge--approved {
    background: var(--color-success-subtle, #d1fae5);
    color: var(--color-success-text, #065f46);
  }
  .approval-widget__badge--rejected {
    background: var(--color-danger-subtle, #fee2e2);
    color: var(--color-danger-text, #991b1b);
  }
  .approval-widget__badge--cancelled {
    background: var(--color-muted-subtle, #f3f4f6);
    color: var(--color-muted-text, #6b7280);
  }
  .approval-widget__badge--expired {
    background: var(--color-muted-subtle, #f3f4f6);
    color: var(--color-muted-text, #6b7280);
  }
  .approval-widget__badge--not_required {
    background: var(--color-info-subtle, #dbeafe);
    color: var(--color-info-text, #1e40af);
  }
  .approval-widget__badge--missing {
    background: var(--color-muted-subtle, #f3f4f6);
    color: var(--color-muted-text, #6b7280);
  }

  .approval-widget__count {
    font-size: 0.8125rem;
    color: var(--color-text-secondary, #6b7280);
  }

  .approval-widget__rejection {
    font-size: 0.8125rem;
    color: var(--color-danger-text, #991b1b);
    margin: 0;
  }

  .approval-widget__expiry {
    font-size: 0.75rem;
    color: var(--color-text-secondary, #6b7280);
    margin: 0;
  }

  .approval-widget__reviewer-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .approval-widget__reviewer-decision {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.8125rem;
  }

  .approval-widget__reviewer-badge {
    font-size: 0.6875rem;
    font-weight: 600;
    padding: 0.0625rem 0.375rem;
    border-radius: 0.1875rem;
    text-transform: uppercase;
  }

  .approval-widget__reviewer-badge--approved {
    background: var(--color-success-subtle, #d1fae5);
    color: var(--color-success-text, #065f46);
  }
  .approval-widget__reviewer-badge--rejected {
    background: var(--color-danger-subtle, #fee2e2);
    color: var(--color-danger-text, #991b1b);
  }

  .approval-widget__reviewer-id {
    font-weight: 500;
  }

  .approval-widget__reviewer-comment {
    color: var(--color-text-secondary, #6b7280);
    font-style: italic;
  }

  .approval-widget__section {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding-top: 0.5rem;
    border-top: 1px solid var(--color-border, #e5e7eb);
  }

  .approval-widget__heading {
    margin: 0;
    font-size: 0.8125rem;
    font-weight: 600;
  }

  .approval-widget__field {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.8125rem;
  }

  .approval-widget__textarea {
    font-family: inherit;
    font-size: 0.8125rem;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--color-border, #d1d5db);
    border-radius: 0.25rem;
    resize: vertical;
    background: var(--color-input-bg, #fff);
    color: var(--color-text-primary, #111827);
  }

  .approval-widget__textarea:focus {
    outline: 2px solid var(--color-focus-ring, #3b82f6);
    outline-offset: -1px;
  }

  .approval-widget__btn {
    align-self: flex-start;
    padding: 0.375rem 0.75rem;
    border: 1px solid var(--color-border, #d1d5db);
    border-radius: 0.25rem;
    background: var(--color-btn-bg, #fff);
    color: var(--color-text-primary, #111827);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
  }

  .approval-widget__btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .approval-widget__btn--primary {
    background: var(--color-primary, #3b82f6);
    color: var(--color-primary-text, #fff);
    border-color: var(--color-primary, #3b82f6);
  }

  .approval-widget__btn--danger {
    background: var(--color-danger, #ef4444);
    color: var(--color-danger-text-inverse, #fff);
    border-color: var(--color-danger, #ef4444);
  }

  .approval-widget__blocker {
    font-size: 0.8125rem;
    padding: 0.375rem 0.625rem;
    border-radius: 0.25rem;
    background: var(--color-warning-subtle, #fef3c7);
    color: var(--color-warning-text, #92400e);
    margin: 0;
    border-left: 3px solid var(--color-warning, #f59e0b);
  }

  .approval-widget__error {
    font-size: 0.8125rem;
    color: var(--color-danger-text, #dc2626);
    margin: 0;
  }

  .approval-widget__hint {
    font-size: 0.8125rem;
    color: var(--color-text-secondary, #6b7280);
    margin: 0;
  }

  .approval-widget__reviewer-picker {
    border: 1px solid var(--color-border, #e5e7eb);
    border-radius: 0.25rem;
    padding: 0.5rem;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }

  .approval-widget__legend {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--color-text-secondary, #6b7280);
  }

  .approval-widget__reviewer-option {
    display: flex;
    align-items: center;
    gap: 0.375rem;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .approval-widget__role-tag {
    font-size: 0.6875rem;
    padding: 0.0625rem 0.25rem;
    border-radius: 0.125rem;
    background: var(--color-muted-subtle, #f3f4f6);
    color: var(--color-text-secondary, #6b7280);
  }

  .approval-widget__radio-group {
    display: flex;
    gap: 1rem;
  }

  .approval-widget__radio-option {
    display: flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.8125rem;
    cursor: pointer;
  }

  .approval-widget__comment-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .approval-widget__comment {
    display: flex;
    flex-direction: column;
    gap: 0.125rem;
    padding: 0.375rem 0.5rem;
    background: var(--color-surface-raised, #f9fafb);
    border-radius: 0.25rem;
  }

  .approval-widget__comment-author {
    font-size: 0.75rem;
    font-weight: 600;
  }

  .approval-widget__comment-time {
    font-size: 0.6875rem;
    color: var(--color-text-secondary, #6b7280);
  }

  .approval-widget__comment-body {
    font-size: 0.8125rem;
    margin: 0;
    white-space: pre-wrap;
  }

  .approval-widget__comment-form {
    display: flex;
    flex-direction: column;
    gap: 0.375rem;
  }
</style>
