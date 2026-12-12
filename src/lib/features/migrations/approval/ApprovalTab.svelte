<script lang="ts">
  import LoaderIcon from "@lucide/svelte/icons/loader-circle";
  import ShieldAlertIcon from "@lucide/svelte/icons/shield-alert";
  import { createQuery, useQueryClient } from "@tanstack/svelte-query";
  import { toast } from "svelte-sonner";
  import {
    browserClient,
    cancelApproval,
    getApprovalStatus,
    listApprovalRequests,
    requestApproval,
    reviewApproval,
    workspace,
    type ApprovalReviewDecision,
  } from "#lib/api/index.ts";
  import { TONE_CLASS } from "#lib/components/badges/tone.ts";
  import ErrorState from "#lib/components/states/ErrorState.svelte";
  import * as Alert from "#lib/components/ui/alert/index.ts";
  import { Badge } from "#lib/components/ui/badge/index.ts";
  import { Button } from "#lib/components/ui/button/index.ts";
  import { Checkbox } from "#lib/components/ui/checkbox/index.ts";
  import { Input } from "#lib/components/ui/input/index.ts";
  import { Label } from "#lib/components/ui/label/index.ts";
  import { Skeleton } from "#lib/components/ui/skeleton/index.ts";
  import { Textarea } from "#lib/components/ui/textarea/index.ts";
  import { formatAbsolute } from "#lib/domain/format/time.ts";
  import { approvalView, mayApprove, mayCancel, within } from "#lib/domain/migrations/approvals.ts";
  import { presentError } from "#lib/features/errors/present.ts";
  import { membersQuery } from "#lib/features/workspace/members/queries.ts";
  import { getLocale } from "#paraglide/runtime.js";
  import { m } from "#paraglide/messages.js";
  import { migrationsKeys } from "../keys.ts";
  import ApprovalComments from "./ApprovalComments.svelte";
  import { ApprovalSender } from "./sender.svelte.ts";

  // A migration's Approval tab (Phase 6 tasks 43 to 46, D19). `approval-status` says where the
  // review stands and what comes next; Request, Review and Cancel are offered only to who may do
  // each, and the server checks again (C7). Every write refetches the approval, the list and the
  // row, and the `migration_approval_*` frames refetch the same keys for everyone else (task 47).

  let {
    workspaceId,
    connectionId,
    migrationId,
    userId,
    editor,
    admin,
    selfApprovalAllowed,
  }: {
    workspaceId: string;
    connectionId: string;
    migrationId: string;
    userId: string | null;
    /** `migration.comment`: request, comment, and cancel one's own request. */
    editor: boolean;
    /** `migration.manage`: review and cancel any request. */
    admin: boolean;
    selfApprovalAllowed: boolean;
  } = $props();

  const id = $props.id();
  const scope = $derived(workspace(workspaceId));
  const queryClient = useQueryClient();
  const locale = getLocale();
  const when = (iso: string) => formatAbsolute(iso, undefined, locale) ?? iso;

  const status = createQuery(() => ({
    queryKey: migrationsKeys.approval(scope, connectionId, migrationId),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      getApprovalStatus(browserClient(scope), connectionId, migrationId, signal),
  }));
  // The status names no creator; the request does. The newest request of this migration is the one
  // the status describes, so it is read only while a request exists.
  const requestFilters = $derived({ migration_id: migrationId, limit: 1, offset: 0 });
  const latest = createQuery(() => ({
    queryKey: migrationsKeys.approvals(scope, connectionId, requestFilters),
    queryFn: ({ signal }: { signal: AbortSignal }) =>
      listApprovalRequests(browserClient(scope), connectionId, requestFilters, signal),
    enabled: status.data?.approval_request_id != null,
  }));
  const members = createQuery(() => membersQuery(workspaceId));

  const current = $derived(status.data);
  const view = $derived(current ? approvalView(current.status) : null);
  const request = $derived(
    latest.data?.items.find((item) => item.id === current?.approval_request_id) ?? null
  );
  const createdBy = $derived(request?.created_by ?? null);
  const nameOf = (user: string | null) => {
    if (user === null) return m.approval_someone();
    const member = members.data?.find((item) => item.user_id === user);
    return member?.name || member?.email || m.approval_someone();
  };

  const pending = $derived(current?.status === "pending");
  const canApprove = $derived(
    pending && mayApprove({ admin, userId, createdBy, selfApprovalAllowed })
  );
  const canCancel = $derived(pending && mayCancel({ admin, editor, userId, createdBy }));
  const canRequest = $derived(editor && view?.next === "request");

  function refetch() {
    for (const resource of ["approval", "approvals", "row"]) {
      void queryClient.invalidateQueries({
        queryKey: migrationsKeys.connection(scope, connectionId).concat(resource),
      });
    }
  }

  // Request (task 44).
  let requesting = $state(false);
  let reason = $state("");
  let picked = $state<string[]>([]);
  let expiresLocal = $state("");
  const requestSender = new ApprovalSender();
  const expiresAt = $derived(expiresLocal ? new Date(expiresLocal) : null);
  const expiresValid = $derived(
    expiresAt === null || (!Number.isNaN(expiresAt.getTime()) && expiresAt.getTime() > Date.now())
  );
  const requestValid = $derived(within(reason, 1, 2000) && expiresValid);
  const reviewers = $derived((members.data ?? []).filter((item) => item.user_id !== userId));

  async function sendRequest() {
    if (!requestValid) return;
    const body = {
      reason: reason.trim(),
      ...(picked.length > 0 ? { requested_reviewer_ids: picked } : {}),
      ...(expiresAt ? { expires_at: expiresAt.toISOString() } : {}),
    };
    const ok = await requestSender.run((key, signal) =>
      requestApproval(
        browserClient(scope),
        connectionId,
        migrationId,
        { ...body, idempotency_key: key },
        signal
      )
    );
    if (!ok) return;
    requesting = false;
    reason = "";
    picked = [];
    expiresLocal = "";
    toast.success(m.approval_requested());
    refetch();
  }

  // Review (task 45): a comment is optional to approve and required to reject.
  let comment = $state("");
  const reviewSender = new ApprovalSender();
  const commentOk = $derived(comment.trim().length === 0 || within(comment, 1, 4000));
  async function review(decision: ApprovalReviewDecision) {
    if (!commentOk || (decision === "rejected" && !within(comment, 1, 4000))) return;
    const text = comment.trim();
    const ok = await reviewSender.run((key, signal) =>
      reviewApproval(
        browserClient(scope),
        connectionId,
        migrationId,
        { decision, idempotency_key: key, ...(text ? { comment: text } : {}) },
        signal
      )
    );
    if (!ok) {
      refetch();
      return;
    }
    comment = "";
    toast.success(m.approval_reviewed());
    refetch();
  }

  // Cancel (task 46).
  let cancelling = $state(false);
  let cancelReason = $state("");
  const cancelSender = new ApprovalSender();
  async function cancel() {
    if (!within(cancelReason, 1, 1000)) return;
    const text = cancelReason.trim();
    const ok = await cancelSender.run((key, signal) =>
      cancelApproval(
        browserClient(scope),
        connectionId,
        migrationId,
        { reason: text, idempotency_key: key },
        signal
      )
    );
    if (!ok) return;
    cancelling = false;
    cancelReason = "";
    toast.success(m.approval_cancelled_done());
    refetch();
  }

  $effect(() => () => {
    requestSender.abort();
    reviewSender.abort();
    cancelSender.abort();
  });
</script>

{#snippet refused(problem: string | null)}
  {#if problem}
    <Alert.Root variant="destructive" data-testid="approval-refused">
      <ShieldAlertIcon aria-hidden="true" />
      <Alert.Title>{m.approval_refused()}</Alert.Title>
      <Alert.Description>{problem}</Alert.Description>
    </Alert.Root>
  {/if}
{/snippet}

<section class="grid gap-6" aria-label={m.approval_tab()} data-testid="approval-tab">
  {#if status.status === "pending"}
    <div class="grid gap-2" aria-busy="true">
      <Skeleton class="h-20 w-full" />
      <Skeleton class="h-10 w-full" />
    </div>
  {:else if status.status === "error"}
    <ErrorState
      error={presentError(status.error, {}, { operation: "read" })}
      onRetry={() => void status.refetch()}
    />
  {:else if current && view}
    <div
      class="grid gap-3 rounded-lg border border-border bg-card p-4"
      data-testid="approval-state"
    >
      <div class="flex flex-wrap items-center gap-2">
        <Badge variant="outline" class={TONE_CLASS[view.tone]} data-testid="approval-status"
          >{view.label}</Badge
        >
        {#if current.approval_required && current.required_approvals > 0}
          <span class="text-sm" data-testid="approval-progress"
            >{m.approval_progress({
              received: String(current.received_approvals),
              required: String(current.required_approvals),
            })}</span
          >
        {/if}
        {#if current.expires_at}
          <span class="text-sm text-text-secondary"
            >{m.approval_expires({ when: when(current.expires_at) })}</span
          >
        {/if}
      </div>
      {#if view.hint}<p class="text-sm text-text-secondary">{view.hint}</p>{/if}
      {#if request}
        <p class="text-sm">
          <span class="text-text-secondary">{m.approvals_reason()}:</span>
          <span class="break-words">{request.reason}</span>
          <span class="text-text-secondary">({nameOf(request.created_by)})</span>
        </p>
      {/if}
      {#if current.rejection_reason}
        <div>
          <p class="text-sm font-medium">{m.approval_rejection_reason()}</p>
          <p class="text-sm break-words" data-testid="rejection-reason">
            {current.rejection_reason}
          </p>
        </div>
      {/if}

      {#if canRequest && !requesting}
        <div>
          <Button onclick={() => (requesting = true)} data-testid="approval-request-open">
            {current.status === "missing" ? m.approval_request() : m.approval_request_again()}
          </Button>
        </div>
      {/if}
    </div>

    {#if requesting && canRequest}
      <form
        class="grid gap-3 rounded-lg border border-border bg-card p-4"
        data-testid="approval-request-form"
        onsubmit={(event) => {
          event.preventDefault();
          void sendRequest();
        }}
      >
        <div class="grid gap-1.5">
          <Label for={`${id}-reason`}>{m.approval_reason()}</Label>
          <Textarea
            id={`${id}-reason`}
            bind:value={reason}
            maxlength={2000}
            rows={3}
            required
            aria-describedby={`${id}-reason-hint`}
          />
          <p id={`${id}-reason-hint`} class="text-xs text-text-secondary">
            {m.approval_reason_hint()}
          </p>
        </div>
        {#if reviewers.length > 0}
          <fieldset class="grid gap-2">
            <legend class="mb-1 text-sm font-medium">{m.approval_reviewers_pick()}</legend>
            {#each reviewers as member (member.user_id)}
              <div class="flex items-center gap-2">
                <Checkbox
                  id={`${id}-r-${member.user_id}`}
                  checked={picked.includes(member.user_id)}
                  onCheckedChange={(on) =>
                    (picked = on
                      ? [...picked, member.user_id]
                      : picked.filter((item) => item !== member.user_id))}
                />
                <Label for={`${id}-r-${member.user_id}`} class="font-normal"
                  >{member.name || member.email || member.user_id}</Label
                >
              </div>
            {/each}
          </fieldset>
        {/if}
        <div class="grid gap-1.5 sm:max-w-xs">
          <Label for={`${id}-expires`}>{m.approval_expires_at()}</Label>
          <Input
            id={`${id}-expires`}
            type="datetime-local"
            bind:value={expiresLocal}
            aria-invalid={!expiresValid}
          />
        </div>
        {@render refused(requestSender.problem)}
        <div class="flex flex-wrap gap-2">
          <Button
            type="submit"
            disabled={!requestValid || requestSender.sending}
            data-testid="approval-request-send"
          >
            {#if requestSender.sending}<LoaderIcon
                class="motion-safe:animate-spin"
                aria-hidden="true"
              />{/if}
            {m.approval_send_request()}
          </Button>
          <Button variant="ghost" onclick={() => (requesting = false)}>{m.confirm_cancel()}</Button>
        </div>
      </form>
    {/if}

    {#if pending && admin}
      <div
        class="grid gap-3 rounded-lg border border-border bg-card p-4"
        data-testid="approval-review"
      >
        <div class="grid gap-1.5">
          <Label for={`${id}-review`}>{m.approval_review_comment()}</Label>
          <Textarea
            id={`${id}-review`}
            bind:value={comment}
            maxlength={4000}
            rows={2}
            aria-describedby={`${id}-review-hint`}
          />
          <p id={`${id}-review-hint`} class="text-xs text-text-secondary">
            {m.approval_review_comment_hint()}
          </p>
        </div>
        {#if !canApprove}
          <p class="text-sm text-text-secondary" data-testid="approval-self-hidden">
            {m.approval_self_hidden()}
          </p>
        {/if}
        {@render refused(reviewSender.problem)}
        <div class="flex flex-wrap gap-2">
          {#if canApprove}
            <Button
              disabled={reviewSender.sending || !commentOk}
              onclick={() => void review("approved")}
              data-testid="approval-approve">{m.approval_approve()}</Button
            >
          {/if}
          <Button
            variant="outline"
            disabled={reviewSender.sending || !within(comment, 1, 4000)}
            onclick={() => void review("rejected")}
            data-testid="approval-reject">{m.approval_reject()}</Button
          >
        </div>
      </div>
    {/if}

    {#if canCancel}
      {#if cancelling}
        <form
          class="grid gap-3 rounded-lg border border-border bg-card p-4"
          data-testid="approval-cancel-form"
          onsubmit={(event) => {
            event.preventDefault();
            void cancel();
          }}
        >
          <div class="grid gap-1.5">
            <Label for={`${id}-cancel`}>{m.approval_cancel_reason()}</Label>
            <Textarea
              id={`${id}-cancel`}
              bind:value={cancelReason}
              maxlength={1000}
              rows={2}
              required
              aria-describedby={`${id}-cancel-hint`}
            />
            <p id={`${id}-cancel-hint`} class="text-xs text-text-secondary">
              {m.approval_cancel_hint()}
            </p>
          </div>
          {@render refused(cancelSender.problem)}
          <div class="flex flex-wrap gap-2">
            <Button
              type="submit"
              variant="destructive"
              disabled={!within(cancelReason, 1, 1000) || cancelSender.sending}
              data-testid="approval-cancel-send">{m.approval_cancel()}</Button
            >
            <Button variant="ghost" onclick={() => (cancelling = false)}
              >{m.confirm_cancel()}</Button
            >
          </div>
        </form>
      {:else}
        <div>
          <Button
            variant="outline"
            onclick={() => (cancelling = true)}
            data-testid="approval-cancel-open">{m.approval_cancel()}</Button
          >
        </div>
      {/if}
    {/if}

    <section aria-labelledby={`${id}-reviews`} class="grid gap-2">
      <h3 id={`${id}-reviews`} class="text-sm font-medium">{m.approval_reviewers()}</h3>
      {#if (current.reviewers ?? []).length === 0}
        <p class="text-sm text-text-secondary">{m.approval_no_reviews()}</p>
      {:else}
        <ul class="grid gap-2">
          {#each current.reviewers ?? [] as reviewer (reviewer.id)}
            <li class="rounded-lg border border-border bg-card p-3" data-testid="approval-reviewer">
              <div class="flex flex-wrap items-center gap-2">
                <span class="font-medium">{nameOf(reviewer.reviewer_id)}</span>
                <Badge
                  variant="outline"
                  class={TONE_CLASS[reviewer.decision === "approved" ? "success" : "danger"]}
                  >{reviewer.decision === "approved"
                    ? m.approval_decision_approved()
                    : m.approval_decision_rejected()}</Badge
                >
                <time class="text-xs text-text-secondary" datetime={reviewer.created_at}
                  >{when(reviewer.created_at)}</time
                >
              </div>
              {#if reviewer.comment}<p class="mt-1 text-sm break-words">{reviewer.comment}</p>{/if}
            </li>
          {/each}
        </ul>
      {/if}
    </section>

    {#if current.approval_request_id}
      <ApprovalComments {workspaceId} {connectionId} {migrationId} canWrite={editor} {nameOf} />
    {/if}
  {/if}
</section>
