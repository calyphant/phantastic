<script lang="ts">
  import type { createMigrationApprovalState } from "$lib/stores/migrations/approval.svelte";
  import MigrationApplyBlockerPanel from "./MigrationApplyBlockerPanel.svelte";

  type ApprovalState = ReturnType<typeof createMigrationApprovalState>;

  let {
    state: approvalState,
    migrationId,
    reviewerDisabledReason = null,
  }: {
    state: ApprovalState;
    migrationId: string;
    reviewerDisabledReason?: string | null;
  } = $props();

  let reason = $state("");
  let comment = $state("");
  let rejectionTouched = $state(false);
  const status = $derived(approvalState.status.data);
  const comments = $derived(approvalState.comments.data?.items ?? []);
  const requestPending = $derived(approvalState.pendingScope === `request:${migrationId}`);
  const reviewPending = $derived(approvalState.pendingScope === `review:${migrationId}`);
  const cancelPending = $derived(approvalState.pendingScope === `cancel:${migrationId}`);
  const commentPending = $derived(approvalState.pendingScope === `comment:${migrationId}`);
  const rejectDisabled = $derived(Boolean(reviewerDisabledReason) || !comment.trim());

  async function requestApproval() {
    if (!reason.trim() || requestPending) return;
    await approvalState.request(migrationId, { reason: reason.trim() });
    reason = "";
    approvalState.startStatusPolling(migrationId);
  }

  async function approve() {
    if (reviewPending || reviewerDisabledReason) return;
    await approvalState.review(migrationId, { decision: "approved", comment: comment.trim() });
    comment = "";
    approvalState.startStatusPolling(migrationId);
  }

  async function reject() {
    rejectionTouched = true;
    if (reviewPending || rejectDisabled) return;
    await approvalState.review(migrationId, { decision: "rejected", comment: comment.trim() });
    comment = "";
    approvalState.startStatusPolling(migrationId);
  }

  async function cancel() {
    if (cancelPending) return;
    await approvalState.cancel(migrationId, {
      reason: comment.trim() || "Cancelled from migration detail",
    });
    comment = "";
    approvalState.stopStatusPolling();
  }

  async function addComment() {
    if (!comment.trim() || commentPending) return;
    await approvalState.comment(migrationId, { comment: comment.trim() });
    comment = "";
  }
</script>

<section class="approval" aria-labelledby="approval-title">
  <div class="approval__head">
    <h3 id="approval-title">Approvals</h3>
    <button
      type="button"
      onclick={() =>
        Promise.all([
          approvalState.loadStatus(migrationId),
          approvalState.loadComments(migrationId),
        ])}
      disabled={approvalState.status.status === "loading" ||
        approvalState.comments.status === "loading"}
    >
      Refresh approvals
    </button>
  </div>

  {#if approvalState.status.status === "loading"}
    <p role="status">Loading approval status…</p>
  {:else if approvalState.status.status === "error"}
    <p role="alert">{approvalState.status.error?.recovery.message}</p>
  {:else if status}
    <p class="meter" role="status">
      {status.received_approvals}/{status.required_approvals} approvals received — {status.status}
    </p>
    {#if status.rejection_reason}<p role="alert">Rejected: {status.rejection_reason}</p>{/if}
    {#if status.expires_at}<p>Expires {status.expires_at}</p>{/if}
    {#if status.reviewers.length}
      <ul aria-label="Reviewer decisions">
        {#each status.reviewers as reviewer (reviewer.id)}
          <li>
            {reviewer.reviewer_id}: {reviewer.decision}{reviewer.comment
              ? ` — ${reviewer.comment}`
              : ""}
          </li>
        {/each}
      </ul>
    {/if}
  {:else}
    <p>Approval status has not been loaded.</p>
  {/if}

  <label for="approval-reason">Request reason</label>
  <input id="approval-reason" bind:value={reason} disabled={requestPending} />
  <button type="button" onclick={requestApproval} disabled={!reason.trim() || requestPending}>
    {requestPending ? "Requesting…" : "Request approval"}
  </button>

  <label for="approval-comment">Review/comment</label>
  <textarea id="approval-comment" bind:value={comment}></textarea>
  <div class="approval__actions">
    <button
      type="button"
      onclick={approve}
      disabled={Boolean(reviewerDisabledReason) || reviewPending}
    >
      {reviewPending ? "Reviewing…" : "Approve"}
    </button>
    <button type="button" onclick={reject} disabled={rejectDisabled || reviewPending}>
      {reviewPending ? "Reviewing…" : "Reject"}
    </button>
    <button type="button" onclick={cancel} disabled={cancelPending}>
      {cancelPending ? "Cancelling…" : "Cancel request"}
    </button>
    <button type="button" onclick={addComment} disabled={!comment.trim() || commentPending}>
      {commentPending ? "Adding…" : "Add comment"}
    </button>
  </div>

  {#if reviewerDisabledReason}<p role="alert">{reviewerDisabledReason}</p>{/if}
  {#if rejectionTouched && !comment.trim()}<p role="alert">A rejection comment is required.</p>{/if}

  {#if approvalState.comments.status === "loading"}
    <p role="status">Loading comments…</p>
  {:else if approvalState.comments.status === "error"}
    <p role="alert">{approvalState.comments.error?.recovery.message}</p>
  {:else if comments.length}
    <ul aria-label="Approval comments">
      {#each comments as item (item.id)}<li>{item.author_id ?? "System"}: {item.comment}</li>{/each}
    </ul>
  {:else}
    <p>No approval comments yet.</p>
  {/if}

  <MigrationApplyBlockerPanel blocker={approvalState.blocker} />
</section>

<style>
  .approval {
    display: grid;
    gap: 0.65rem;
    border: 1px solid #dbe3ef;
    border-radius: 1rem;
    padding: 1rem;
  }
  .approval__head,
  .approval__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    justify-content: space-between;
  }
  .approval__actions {
    justify-content: start;
  }
  h3,
  p,
  ul {
    margin: 0;
  }
  ul {
    padding-left: 1.2rem;
  }
  input,
  textarea,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    padding: 0.5rem 0.7rem;
  }
  .meter {
    font-weight: 750;
  }
</style>
