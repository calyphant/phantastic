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
</script>

<section class="approval" aria-labelledby="approval-title">
  <h3 id="approval-title">Approvals</h3>
  {#if approvalState.status.status === "loading"}<p>
      Loading approval status…
    </p>{:else if approvalState.status.status === "error"}<p role="alert">
      {approvalState.status.error?.recovery.message}
    </p>{:else if approvalState.status.data}<p>
      {approvalState.status.data.received_approvals}/{approvalState.status.data.required_approvals} approvals
      received — {approvalState.status.data.status}
    </p>{:else}<p>Approval status has not been loaded.</p>{/if}
  <label for="approval-reason">Request reason</label><input
    id="approval-reason"
    bind:value={reason}
  />
  <button
    type="button"
    onclick={() => approvalState.request(migrationId, { reason })}
    disabled={!reason.trim()}>Request approval</button
  >
  <label for="approval-comment">Review/comment</label><textarea
    id="approval-comment"
    bind:value={comment}></textarea>
  <button
    type="button"
    onclick={() => approvalState.review(migrationId, { decision: "approved", comment })}
    disabled={Boolean(reviewerDisabledReason)}>Approve</button
  >
  <button
    type="button"
    onclick={() => approvalState.review(migrationId, { decision: "rejected", comment })}
    disabled={Boolean(reviewerDisabledReason) || !comment.trim()}>Reject</button
  >
  <button
    type="button"
    onclick={() => approvalState.cancel(migrationId, { reason: comment || "Cancelled" })}
    >Cancel request</button
  >
  <button
    type="button"
    onclick={() => approvalState.comment(migrationId, { comment })}
    disabled={!comment.trim()}>Add comment</button
  >
  {#if reviewerDisabledReason}<p role="alert">{reviewerDisabledReason}</p>{/if}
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
  h3,
  p {
    margin: 0;
  }
  input,
  textarea,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    padding: 0.5rem 0.7rem;
  }
</style>
