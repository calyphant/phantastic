<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy, onMount, untrack } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type {
    ConnectionResponse,
    ListApprovalRequestsParams,
    MigrationApprovalPolicyRiskLevel,
    MigrationApprovalRequestResponse,
    MigrationApprovalRequestStatus,
    MigrationApprovalStatusResponse,
    TeamsWorkspaceMember,
    TeamsWorkspace,
  } from "#lib/api/types.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import MigrationDetailPanel from "#lib/components/migrations/MigrationDetailPanel.svelte";
  import MigrationApprovalReviewModal from "#lib/components/migrations/MigrationApprovalReviewModal.svelte";
  import MigrationApprovalCancelModal from "#lib/components/migrations/MigrationApprovalCancelModal.svelte";
  import { createDetailFetchersFromApi } from "#lib/stores/migrations/detail-state.svelte.ts";
  import { createMigrationEventRefreshDispatcher } from "#lib/stores/migrations/event-refresh-dispatcher.svelte.ts";
  import { createApprovalPollRegistry } from "#lib/stores/migrations/approval-poll-registry.svelte.ts";
  import {
    createApprovalQueueState,
    createApprovalQueueFetchersFromApi,
    createApprovalStatusFetcherFromApi,
    reviewerDisplayName,
    statusFilterLabel,
    APPROVAL_QUEUE_STATUS_FILTERS,
  } from "#lib/stores/migrations/approval-queue-state.svelte.ts";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived(page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived(page.data?.connectionId as string);
  const slug = $derived(page.data?.workspaceSlug as string);
  const workspace = $derived(page.data?.workspace as TeamsWorkspace | undefined);
  const currentUserId = $derived((page.data?.user?.id as string | undefined) ?? "");
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);

  // svelte-ignore state_referenced_locally
  const initialConnId = connId;

  const dispatcher = createMigrationEventRefreshDispatcher();
  const pollRegistry = createApprovalPollRegistry({
    connectionId: initialConnId,
    fetch: createApprovalStatusFetcherFromApi(api.engine.migrations),
  });

  const queue = createApprovalQueueState({
    connectionId: initialConnId,
    fetchers: createApprovalQueueFetchersFromApi(api.engine.migrations),
    pollRegistry,
    eventDispatcher: dispatcher,
    filters: { limit: 25, offset: 0 },
  });

  const detailFetchers = createDetailFetchersFromApi(api.engine.migrations);

  // Approval-widget fetchers hand the widget the exact seams it needs — the
  // detail panel receives them via `approvalWidget` context so the request
  // modal is reachable inside the approvals tab too.
  const approvalWidgetFetchers = {
    approvalStatus: (id: string, migId: string) => api.engine.migrations.approvalStatus(id, migId),
    createApprovalRequest: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.createApprovalRequest>[2]
    ) => api.engine.migrations.createApprovalRequest(id, migId, body),
    reviewApproval: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.reviewApproval>[2]
    ) => api.engine.migrations.reviewApproval(id, migId, body),
    cancelApproval: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.cancelApproval>[2]
    ) => api.engine.migrations.cancelApproval(id, migId, body),
    listApprovalComments: (
      id: string,
      migId: string,
      params: Parameters<typeof api.engine.migrations.listApprovalComments>[2]
    ) => api.engine.migrations.listApprovalComments(id, migId, params),
    addApprovalComment: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.addApprovalComment>[2]
    ) => api.engine.migrations.addApprovalComment(id, migId, body),
  };

  // Workspace members feed § 4.7.6 reviewer display resolution: current names for
  // known reviewers, "Former member" fallback for ids that left the workspace.
  let members = $state<TeamsWorkspaceMember[]>([]);
  let membersError = $state<string | null>(null);

  onMount(async () => {
    if (!workspace?.id) return;
    const result = await api.iam.teams.listWorkspaceMembers(workspace.id);
    if (result.ok) {
      members = result.data.members ?? [];
    } else {
      membersError = "Reviewer names may show as ids — couldn't load workspace members.";
    }
  });

  onDestroy(() => {
    queue.dispose();
    pollRegistry.dispose();
    dispatcher.dispose();
  });

  const listStatus = $derived(queue.snapshot.list);
  const rows = $derived(listStatus.status === "loaded" ? listStatus.data.items : []);
  const total = $derived(listStatus.status === "loaded" ? listStatus.data.total : 0);
  const limit = $derived(queue.snapshot.filters.limit ?? 25);
  const offset = $derived(queue.snapshot.filters.offset ?? 0);
  const pageIndex = $derived(Math.floor(offset / Math.max(1, limit)));
  const pageCount = $derived(Math.max(1, Math.ceil(total / Math.max(1, limit))));

  // Filter selectors — controlled inputs bind here, then push through setFilters
  // so filter changes trigger a fresh fetch. Kept in local state so the visible
  // select values survive a background refresh.
  let statusFilter = $state<MigrationApprovalRequestStatus | "">("");
  let riskLevelFilter = $state<MigrationApprovalPolicyRiskLevel | "">("");
  let migrationIdFilter = $state("");
  let requesterFilter = $state("");
  let expiresBeforeFilter = $state("");
  let expiresAfterFilter = $state("");
  let sortByFilter = $state<NonNullable<ListApprovalRequestsParams["sort_by"]> | "">("");
  let sortDirectionFilter = $state<"asc" | "desc" | "">("");

  const RISK_LEVEL_FILTERS: readonly MigrationApprovalPolicyRiskLevel[] = [
    "safe",
    "normal",
    "risky",
    "destructive",
    "security_sensitive",
  ];
  const SORT_BY_FILTERS: readonly NonNullable<ListApprovalRequestsParams["sort_by"]>[] = [
    "created_at",
    "updated_at",
    "expires_at",
    "status",
    "risk_level",
  ];

  function applyFilters() {
    queue.setFilters({
      status: statusFilter === "" ? null : statusFilter,
      riskLevel: riskLevelFilter === "" ? null : riskLevelFilter,
      migrationId: migrationIdFilter.trim() === "" ? null : migrationIdFilter.trim(),
      createdBy: requesterFilter === "" ? null : requesterFilter,
      expiresBefore: expiresBeforeFilter === "" ? null : new Date(expiresBeforeFilter).toISOString(),
      expiresAfter: expiresAfterFilter === "" ? null : new Date(expiresAfterFilter).toISOString(),
      sortBy: sortByFilter === "" ? null : sortByFilter,
      sortDirection: sortDirectionFilter === "" ? null : sortDirectionFilter,
      offset: 0,
    });
  }

  function clearFilters() {
    statusFilter = "";
    riskLevelFilter = "";
    migrationIdFilter = "";
    requesterFilter = "";
    expiresBeforeFilter = "";
    expiresAfterFilter = "";
    sortByFilter = "";
    sortDirectionFilter = "";
    queue.setFilters({
      status: null,
      riskLevel: null,
      migrationId: null,
      createdBy: null,
      expiresBefore: null,
      expiresAfter: null,
      sortBy: null,
      sortDirection: null,
      offset: 0,
    });
  }

  function gotoPage(nextPageIndex: number) {
    const nextOffset = Math.max(0, nextPageIndex) * limit;
    queue.setFilters({ offset: nextOffset });
  }

  function toggleRow(request: MigrationApprovalRequestResponse) {
    if (queue.snapshot.expandedRequestId === request.id) {
      queue.collapseRequest();
    } else {
      queue.expandRequest(request.id);
    }
  }

  function displayName(id: string): string {
    return reviewerDisplayName(id, members);
  }

  function statusChipClass(status: MigrationApprovalRequestStatus): string {
    return `chip chip--${status}`;
  }

  function relativeTime(iso: string): string {
    const then = new Date(iso).getTime();
    const diff = Date.now() - then;
    const minutes = Math.round(diff / 60_000);
    if (minutes < 1) return "just now";
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.round(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.round(hours / 24);
    return `${days}d ago`;
  }

  // Live status for a row, preferring the poller's fresh value over the
  // list-embedded snapshot (which may be stale by the time a review arrives).
  function liveStatus(
    request: MigrationApprovalRequestResponse
  ): MigrationApprovalStatusResponse | null {
    const row = queue.snapshot.rows[request.id];
    if (row?.status.status === "loaded") return row.status.data;
    return null;
  }

  // Any request the queue lists for a resolved status is one the queue page
  // can no longer act on beyond viewing history — surface map § 4.1.3 names
  // this as the `approval_already_resolved` branch.
  function isResolved(request: MigrationApprovalRequestResponse): boolean {
    return request.status !== "pending";
  }

  // Row-scoped modal state — one review/cancel modal open at a time. Kept
  // outside the queue snapshot so re-fetches don't collapse an in-flight modal.
  let reviewModalRequest = $state<MigrationApprovalRequestResponse | null>(null);
  let cancelModalRequest = $state<MigrationApprovalRequestResponse | null>(null);

  function openReview(request: MigrationApprovalRequestResponse) {
    reviewModalRequest = request;
  }

  function openCancel(request: MigrationApprovalRequestResponse) {
    cancelModalRequest = request;
  }

  function handleStatusMutation(migrationId: string, status: MigrationApprovalStatusResponse) {
    // Merge the fresh status into the queue so the row chip and counts update
    // without waiting on the next poll tick; the event refresh will still fire
    // and reconcile any race.
    queue.applyStatusUpdate(migrationId, status);
  }

  // Deep-link support: `?request={id}` opens the given request's detail on load.
  $effect(() => {
    const wanted = page.url.searchParams.get("request");
    untrack(() => {
      if (wanted && queue.snapshot.rows[wanted] && queue.snapshot.expandedRequestId !== wanted) {
        queue.expandRequest(wanted);
      }
    });
  });
</script>

<svelte:head>
  <title>Approvals — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="queue-page">
  <header class="queue-page__header">
    <nav class="queue-page__breadcrumbs" aria-label="Breadcrumbs">
      <a href={timelineHref}>← Back to timeline</a>
    </nav>
    <div class="queue-page__title-row">
      <h1>Approval queue</h1>
      {#if queue.snapshot.refreshing}
        <span class="queue-page__refreshing" aria-live="polite">Refreshing…</span>
      {/if}
    </div>
    <p class="queue-page__hint">
      Requests awaiting review on <code>{conn?.name ?? connId}</code>. Open a request to see the
      migration behind it and its review thread.
    </p>
    {#if membersError}
      <p class="queue-page__notice" role="status">{membersError}</p>
    {/if}
  </header>

  <section class="queue-page__filters" aria-label="Queue filters">
    <label class="filter">
      <span class="filter__label">Status</span>
      <select class="filter__control" bind:value={statusFilter} onchange={applyFilters}>
        <option value="">{statusFilterLabel(null)}</option>
        {#each APPROVAL_QUEUE_STATUS_FILTERS as status (status)}
          <option value={status}>{statusFilterLabel(status)}</option>
        {/each}
      </select>
    </label>

    <label class="filter">
      <span class="filter__label">Risk level</span>
      <select class="filter__control" bind:value={riskLevelFilter} onchange={applyFilters}>
        <option value="">Any risk level</option>
        {#each RISK_LEVEL_FILTERS as risk (risk)}
          <option value={risk}>{risk}</option>
        {/each}
      </select>
    </label>

    <label class="filter">
      <span class="filter__label">Requester</span>
      <select class="filter__control" bind:value={requesterFilter} onchange={applyFilters}>
        <option value="">Anyone</option>
        {#each members as member (member.user_id)}
          <option value={member.user_id}>{member.name}</option>
        {/each}
      </select>
    </label>

    <label class="filter">
      <span class="filter__label">Migration ID</span>
      <input
        class="filter__control"
        type="text"
        placeholder="UUID"
        bind:value={migrationIdFilter}
        onchange={applyFilters}
      />
    </label>

    <label class="filter">
      <span class="filter__label">Expires after</span>
      <input
        class="filter__control"
        type="datetime-local"
        bind:value={expiresAfterFilter}
        onchange={applyFilters}
      />
    </label>

    <label class="filter">
      <span class="filter__label">Expires before</span>
      <input
        class="filter__control"
        type="datetime-local"
        bind:value={expiresBeforeFilter}
        onchange={applyFilters}
      />
    </label>

    <label class="filter">
      <span class="filter__label">Sort by</span>
      <select class="filter__control" bind:value={sortByFilter} onchange={applyFilters}>
        <option value="">Created (default)</option>
        {#each SORT_BY_FILTERS as field (field)}
          <option value={field}>{field}</option>
        {/each}
      </select>
    </label>

    <label class="filter">
      <span class="filter__label">Sort direction</span>
      <select class="filter__control" bind:value={sortDirectionFilter} onchange={applyFilters}>
        <option value="">Descending (default)</option>
        <option value="asc">Ascending</option>
        <option value="desc">Descending</option>
      </select>
    </label>

    <button type="button" class="btn btn-ghost" onclick={clearFilters}>Clear filters</button>
  </section>

  {#if listStatus.status === "loading"}
    <div class="queue-page__skeleton" aria-hidden="true">
      {#each Array(3) as _, i (i)}
        <div class="queue-page__skeleton-row"></div>
      {/each}
    </div>
  {:else if listStatus.status === "error" && listStatus.failureType === "insufficient_role"}
    <div class="queue-page__banner queue-page__banner--error" role="alert">
      You don't have access to view approvals on this connection.
    </div>
  {:else if listStatus.status === "error"}
    <div class="queue-page__banner queue-page__banner--error" role="alert">
      Failed to load approvals: {listStatus.message}
    </div>
  {:else if rows.length === 0}
    <div class="queue-page__empty">
      <h2>No approval requests</h2>
      <p>
        {#if statusFilter || riskLevelFilter || migrationIdFilter || requesterFilter || expiresBeforeFilter || expiresAfterFilter}
          No requests match the current filters. Clear a filter to widen the results.
        {:else}
          Nothing is waiting on review right now.
        {/if}
      </p>
    </div>
  {:else}
    <ol class="queue-page__list">
      {#each rows as request (request.id)}
        {@const rowState = queue.snapshot.rows[request.id]}
        {@const expanded = queue.snapshot.expandedRequestId === request.id}
        {@const live = liveStatus(request)}
        {@const effectiveStatus = live?.status ?? request.status}
        <li class="queue-row" class:queue-row--expanded={expanded}>
          <button
            type="button"
            class="queue-row__summary"
            aria-expanded={expanded}
            aria-controls={`queue-row-body-${request.id}`}
            onclick={() => toggleRow(request)}
          >
            <span
              class={statusChipClass(effectiveStatus as MigrationApprovalRequestStatus)}
              aria-label={`Status ${effectiveStatus}`}
            >
              {effectiveStatus}
            </span>
            <span class="queue-row__reason" title={request.reason}>{request.reason}</span>
            <span class="queue-row__requester">
              Requested by <strong>{displayName(request.created_by)}</strong>
            </span>
            <span class="queue-row__age" title={request.created_at}>
              {relativeTime(request.created_at)}
            </span>
            <span class="queue-row__risk chip chip--{request.risk_level}">
              {request.risk_level}
            </span>
            <span class="queue-row__approvals">
              {live?.received_approvals ?? request.received_approvals}/{live?.required_approvals ??
                request.required_approvals}
            </span>
          </button>

          {#if request.reviewers.length > 0}
            <ul class="queue-row__reviewers" aria-label="Reviewer decisions">
              {#each request.reviewers as reviewer (reviewer.id)}
                <li class="queue-row__reviewer">
                  <span class="chip chip--{reviewer.decision}">{reviewer.decision}</span>
                  <span class="queue-row__reviewer-name">{displayName(reviewer.reviewer_id)}</span>
                  {#if reviewer.comment}
                    <span class="queue-row__reviewer-comment">"{reviewer.comment}"</span>
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}

          {#if expanded}
            <div class="queue-row__body" id={`queue-row-body-${request.id}`}>
              {#if isResolved(request)}
                <p class="queue-row__resolved-notice" role="status">
                  This request is <strong>{effectiveStatus}</strong>. It's shown here for history —
                  no further review actions apply.
                </p>
              {/if}

              <section class="queue-row__panel" aria-label="Migration detail">
                <MigrationDetailPanel
                  connectionId={connId}
                  migrationId={request.migration_id}
                  fetchers={detailFetchers}
                  approvalWidget={{
                    currentUserId,
                    riskLevel: request.risk_level,
                    members,
                    fetchers: approvalWidgetFetchers,
                    classifyFailure: (f) => api.engine.migrations.classifyFailure(f),
                    migrationLabel: request.reason,
                    migrationVersion: request.migration_id,
                  }}
                />
              </section>

              <section class="queue-row__comments" aria-label="Approval comments">
                <h3 class="queue-row__section-heading">Comments</h3>
                {#if rowState?.comments.status === "loading"}
                  <p class="queue-row__muted">Loading comments…</p>
                {:else if rowState?.comments.status === "error"}
                  {#if rowState.comments.failureType === "approval_request_not_found"}
                    <p class="queue-row__muted">
                      This approval request no longer exists — it may have been cancelled or the
                      migration deleted. Refresh the queue to reconcile.
                    </p>
                  {:else}
                    <p class="queue-row__error">
                      Couldn't load comments: {rowState.comments.message}
                    </p>
                  {/if}
                {:else if rowState?.comments.status === "loaded"}
                  {#if rowState.comments.data.length === 0}
                    <p class="queue-row__muted">No comments yet.</p>
                  {:else}
                    <ul class="queue-row__comment-list">
                      {#each rowState.comments.data as comment (comment.id)}
                        <li class="queue-row__comment">
                          <span class="queue-row__comment-author">
                            {comment.author_id ? displayName(comment.author_id) : "System"}
                          </span>
                          <time class="queue-row__comment-time" datetime={comment.created_at}>
                            {relativeTime(comment.created_at)}
                          </time>
                          <p class="queue-row__comment-body">{comment.comment}</p>
                        </li>
                      {/each}
                    </ul>
                    {#if rowState.commentsTotal !== null && rowState.comments.data.length < rowState.commentsTotal}
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm"
                        disabled={rowState.commentsLoadingMore}
                        onclick={() => queue.loadMoreComments(request.id)}
                      >
                        {rowState.commentsLoadingMore ? "Loading…" : "Load more comments"}
                      </button>
                    {/if}
                  {/if}
                {/if}
                {#if request.status === "pending"}
                  <div class="queue-row__actions" role="group" aria-label="Request actions">
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      onclick={() => openReview(request)}
                    >
                      Submit review
                    </button>
                    <button
                      type="button"
                      class="btn btn-ghost btn-sm"
                      onclick={() => openCancel(request)}
                    >
                      Cancel request
                    </button>
                  </div>
                {/if}
              </section>
            </div>
          {/if}
        </li>
      {/each}
    </ol>

    <nav class="queue-page__pagination" aria-label="Pagination">
      <button
        type="button"
        class="btn btn-ghost"
        disabled={pageIndex === 0}
        onclick={() => gotoPage(pageIndex - 1)}
      >
        ← Previous
      </button>
      <span class="queue-page__page-info">
        Page {pageIndex + 1} of {pageCount} · {total} request{total === 1 ? "" : "s"}
      </span>
      <button
        type="button"
        class="btn btn-ghost"
        disabled={pageIndex >= pageCount - 1}
        onclick={() => gotoPage(pageIndex + 1)}
      >
        Next →
      </button>
    </nav>
  {/if}

  {#if reviewModalRequest}
    {@const target = reviewModalRequest}
    {#key target.id}
      <MigrationApprovalReviewModal
        connectionId={connId}
        migrationId={target.migration_id}
        {currentUserId}
        request={target}
        fetch={async (id, migId, body, signal) => {
          const result = await api.engine.migrations.reviewApproval(id, migId, body);
          if (signal.aborted) throw new DOMException("aborted", "AbortError");
          return result;
        }}
        classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
        onSuccess={(status) => handleStatusMutation(target.migration_id, status)}
        onClose={() => (reviewModalRequest = null)}
      />
    {/key}
  {/if}

  {#if cancelModalRequest}
    {@const target = cancelModalRequest}
    {#key target.id}
      <MigrationApprovalCancelModal
        connectionId={connId}
        migrationId={target.migration_id}
        request={target}
        fetch={async (id, migId, body, signal) => {
          const result = await api.engine.migrations.cancelApproval(id, migId, body);
          if (signal.aborted) throw new DOMException("aborted", "AbortError");
          return result;
        }}
        classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
        onSuccess={(status) => handleStatusMutation(target.migration_id, status)}
        onClose={() => (cancelModalRequest = null)}
      />
    {/key}
  {/if}

  <p class="queue-page__current-user" hidden={!currentUserId}>
    Signed in as <code>{currentUserId}</code>
  </p>
</div>

<style>
  .queue-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1100px;
    margin: 0 auto;
    width: 100%;
  }

  .queue-page__header {
    display: grid;
    gap: 0.375rem;
  }

  .queue-page__breadcrumbs a {
    color: var(--text-secondary);
    font-size: 0.8125rem;
    text-decoration: none;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid transparent;
  }

  .queue-page__breadcrumbs a:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
    border-color: var(--border);
  }

  .queue-page__title-row {
    display: flex;
    align-items: baseline;
    gap: 0.75rem;
  }

  .queue-page__title-row h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .queue-page__refreshing {
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .queue-page__hint {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .queue-page__notice {
    margin: 0;
    padding: 0.375rem 0.625rem;
    font-size: 0.8125rem;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border: 1px solid var(--warning-border, var(--border));
    color: var(--warning);
    border-radius: 6px;
  }

  .queue-page__filters {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    gap: 0.5rem 0.75rem;
    padding: 0.625rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
  }

  .filter {
    display: grid;
    gap: 0.25rem;
    font-size: 0.75rem;
    min-width: 10rem;
  }

  .filter__label {
    color: var(--text-secondary);
    font-weight: 600;
  }

  .filter__control {
    font: inherit;
    padding: 0.375rem 0.5rem;
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-primary);
    border-radius: 6px;
  }

  .queue-page__banner {
    padding: 0.625rem 0.75rem;
    border-radius: var(--radius-md, 8px);
    font-size: 0.875rem;
    border: 1px solid var(--border);
  }

  .queue-page__banner--error {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    border-color: var(--error);
    color: var(--error);
  }

  .queue-page__empty {
    padding: 2.5rem 1rem;
    text-align: center;
    background: var(--surface);
    border: 1px dashed var(--border);
    border-radius: var(--radius-lg, 12px);
    color: var(--text-secondary);
  }

  .queue-page__empty h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
    color: var(--text-primary);
  }

  .queue-page__skeleton {
    display: grid;
    gap: 0.5rem;
  }

  .queue-page__skeleton-row {
    height: 56px;
    border-radius: 8px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: queue-shimmer 1.4s infinite;
  }

  @keyframes queue-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .queue-page__list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.5rem;
  }

  .queue-row {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.5rem;
    display: grid;
    gap: 0.375rem;
  }

  .queue-row--expanded {
    border-color: var(--brand, var(--border-strong, var(--border)));
    box-shadow: 0 0 0 1px color-mix(in oklab, var(--brand, var(--border-strong)) 30%, transparent);
  }

  .queue-row__summary {
    display: grid;
    grid-template-columns: auto 1fr auto auto auto auto;
    align-items: center;
    gap: 0.5rem;
    background: none;
    border: none;
    text-align: left;
    padding: 0.375rem 0.5rem;
    font: inherit;
    color: inherit;
    cursor: pointer;
    border-radius: 6px;
  }

  .queue-row__summary:hover {
    background: var(--surface-subtle);
  }

  .queue-row__reason {
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .queue-row__requester,
  .queue-row__age,
  .queue-row__approvals {
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .queue-row__approvals {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
  }

  .chip {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-muted);
  }

  .chip--pending {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
  }

  .chip--approved {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }

  .chip--rejected,
  .chip--destructive {
    color: var(--error);
    border-color: color-mix(in oklab, var(--error) 40%, transparent);
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
  }

  .chip--cancelled,
  .chip--expired {
    color: var(--text-muted);
  }

  .chip--risky,
  .chip--security_sensitive {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
  }

  .queue-row__reviewers {
    list-style: none;
    padding: 0 0.5rem;
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .queue-row__reviewer {
    display: inline-flex;
    align-items: center;
    gap: 0.375rem;
    padding: 2px 6px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
    font-size: 0.75rem;
  }

  .queue-row__reviewer-name {
    font-weight: 500;
    color: var(--text-primary);
  }

  .queue-row__reviewer-comment {
    color: var(--text-secondary);
    font-style: italic;
  }

  .queue-row__body {
    display: grid;
    gap: 0.75rem;
    padding: 0.5rem;
    border-top: 1px solid var(--border);
  }

  .queue-row__resolved-notice {
    margin: 0;
    padding: 0.5rem 0.625rem;
    border-radius: 6px;
    background: color-mix(in oklab, var(--info, var(--text-muted)) 8%, var(--surface));
    color: var(--text-secondary);
    font-size: 0.8125rem;
    border-left: 3px solid var(--info, var(--border-strong, var(--border)));
  }

  .queue-row__panel {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    padding: 0.75rem;
  }

  .queue-row__comments {
    display: grid;
    gap: 0.5rem;
  }

  .queue-row__section-heading {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 600;
  }

  .queue-row__muted {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
  }

  .queue-row__deferred {
    font-style: italic;
  }

  .queue-row__error {
    margin: 0;
    color: var(--error);
    font-size: 0.8125rem;
  }

  .queue-row__comment-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.5rem;
  }

  .queue-row__comment {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.25rem 0.5rem;
    padding: 0.5rem 0.625rem;
    background: var(--surface-subtle);
    border-radius: 6px;
  }

  .queue-row__comment-author {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .queue-row__comment-time {
    font-size: 0.6875rem;
    color: var(--text-muted);
    text-align: right;
  }

  .queue-row__actions {
    display: flex;
    gap: 0.5rem;
    padding-top: 0.25rem;
  }

  .queue-row__comment-body {
    grid-column: 1 / -1;
    margin: 0;
    font-size: 0.8125rem;
    white-space: pre-wrap;
  }

  .queue-page__pagination {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    justify-content: center;
    padding: 0.5rem 0;
  }

  .queue-page__page-info {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
  }

  .queue-page__current-user {
    margin: 0.5rem 0 0;
    text-align: right;
    font-size: 0.6875rem;
    color: var(--text-muted);
  }
</style>
