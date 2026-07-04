<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/migrations/approvals/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    MigrationApprovalCommentResponse,
    MigrationApprovalPolicyRiskLevel,
    MigrationApprovalRequestResponse,
    MigrationApprovalRequestStatus,
  } from "$lib/api";
  import { fmtDate, fmtDateLong, failureMessage, newIdempotencyKey } from "../shared";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  function scopedToast(status: number | undefined, title: string, msg?: string) {
    const s = workspaceScopedStatusMessage(status);
    if (s) toast.error(s.title, s.message);
    else toast.error(title, msg);
  }

  function migrationUrl(migId: string): string {
    return `/w/${slug}/connections/${connId}/migrations/${migId}`;
  }

  // ─── State ───────────────────────────────────────────────────────────
  const PAGE_SIZE = 50;
  let requests = $state<MigrationApprovalRequestResponse[]>([]);
  let total = $state(0);
  let loading = $state(true);
  let loadingMore = $state(false);

  const STATUSES: MigrationApprovalRequestStatus[] = ["pending", "approved", "rejected", "cancelled", "expired"];
  const RISK_LEVELS: MigrationApprovalPolicyRiskLevel[] = ["safe", "normal", "risky", "destructive", "security_sensitive"];
  let statusFilter = $state<MigrationApprovalRequestStatus | "all">("pending");
  let riskFilter = $state<MigrationApprovalPolicyRiskLevel | "all">("all");

  let selected = $state<MigrationApprovalRequestResponse | null>(null);
  let comments = $state<MigrationApprovalCommentResponse[]>([]);
  let commentsLoading = $state(false);
  let newComment = $state("");
  let submittingComment = $state(false);

  let reviewBusy = $state(false);
  let rejectComment = $state("");
  let showRejectField = $state(false);
  let cancelling = $state(false);
  let cancelReason = $state("");
  let confirmCancel = $state(false);

  // ─── Load ─────────────────────────────────────────────────────────────
  async function load(reset = true) {
    if (reset) { loading = true; } else { loadingMore = true; }
    try {
      const params: Record<string, unknown> = { limit: PAGE_SIZE, offset: reset ? 0 : requests.length };
      if (statusFilter !== "all") params.status = statusFilter;
      if (riskFilter !== "all") params.risk_level = riskFilter;
      const r = await api.engine.migrations.listConnectionApprovalRequests(connId, params);
      if (r.ok) {
        requests = reset ? r.data.items : [...requests, ...r.data.items];
        total = r.data.total;
      } else {
        scopedToast(r.meta.status, "Couldn't load approvals", failureMessage(r));
      }
    } catch {
      toast.error("Network error");
    } finally {
      loading = false;
      loadingMore = false;
    }
  }

  function refilter() {
    void load(true);
  }

  // ─── Detail drawer ──────────────────────────────────────────────────────
  async function openDetail(req: MigrationApprovalRequestResponse) {
    selected = req;
    showRejectField = false;
    rejectComment = "";
    cancelReason = "";
    confirmCancel = false;
    comments = [];
    commentsLoading = true;
    try {
      const r = await api.engine.migrations.listApprovalComments(connId, req.migration_id, { limit: 100 });
      if (r.ok) comments = r.data.items;
    } finally {
      commentsLoading = false;
    }
  }

  function closeDetail() {
    selected = null;
  }

  // ─── Review ───────────────────────────────────────────────────────────
  async function approve() {
    if (!selected) return;
    reviewBusy = true;
    try {
      const r = await api.engine.migrations.reviewApproval(connId, selected.migration_id, {
        idempotency_key: newIdempotencyKey(),
        decision: "approved",
      });
      if (r.ok) {
        toast.success("Approved");
        await load(true);
        closeDetail();
      } else {
        scopedToast(r.meta.status, "Approve failed", failureMessage(r));
      }
    } catch { toast.error("Network error"); }
    finally { reviewBusy = false; }
  }

  async function reject() {
    if (!selected || !rejectComment.trim()) return;
    reviewBusy = true;
    try {
      const r = await api.engine.migrations.reviewApproval(connId, selected.migration_id, {
        idempotency_key: newIdempotencyKey(),
        decision: "rejected",
        comment: rejectComment.trim(),
      });
      if (r.ok) {
        toast.success("Rejected");
        await load(true);
        closeDetail();
      } else {
        scopedToast(r.meta.status, "Reject failed", failureMessage(r));
      }
    } catch { toast.error("Network error"); }
    finally { reviewBusy = false; }
  }

  // ─── Cancel ───────────────────────────────────────────────────────────
  async function cancelRequest() {
    if (!selected || !cancelReason.trim()) return;
    cancelling = true;
    try {
      const r = await api.engine.migrations.cancelApproval(connId, selected.migration_id, {
        idempotency_key: newIdempotencyKey(),
        reason: cancelReason.trim(),
      });
      if (r.ok) {
        toast.success("Request cancelled");
        await load(true);
        closeDetail();
      } else {
        scopedToast(r.meta.status, "Cancel failed", failureMessage(r));
      }
    } catch { toast.error("Network error"); }
    finally { cancelling = false; }
  }

  // ─── Comments ─────────────────────────────────────────────────────────
  async function submitComment() {
    if (!selected || !newComment.trim()) return;
    submittingComment = true;
    try {
      const r = await api.engine.migrations.addApprovalComment(connId, selected.migration_id, {
        idempotency_key: newIdempotencyKey(),
        comment: newComment.trim(),
      });
      if (r.ok) {
        comments = [r.data, ...comments];
        newComment = "";
      } else {
        scopedToast(r.meta.status, "Comment failed", failureMessage(r));
      }
    } catch { toast.error("Network error"); }
    finally { submittingComment = false; }
  }

  onMount(() => load(true));
</script>

<svelte:head>
  <title>Approvals — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="pg">
  <header class="pg__header">
    <div>
      <h1 class="pg__title">Approvals</h1>
      <p class="pg__subtitle">{#if loading}Loading…{:else}{total} request{total !== 1 ? "s" : ""}{/if}</p>
    </div>
    <button class="btn btn--ghost btn--icon" onclick={() => load(true)} disabled={loading} aria-label="Refresh">
      <svg width="15" height="15" viewBox="0 0 15 15" fill="none" class:spinning={loading}>
        <path d="M13 7.5A5.5 5.5 0 1 1 7.5 2M13 2v4H9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
      </svg>
    </button>
  </header>

  <p class="section-hint">
    Governance-gated migrations wait here for reviewer sign-off. Rejections require a comment;
    self-approval is blocked server-side.
  </p>

  <!-- ─── Filters ─── -->
  <div class="filters">
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected={statusFilter === "all"} class="tab {statusFilter === 'all' ? 'tab--active' : ''}" onclick={() => { statusFilter = "all"; refilter(); }}>All</button>
      {#each STATUSES as st (st)}
        <button role="tab" aria-selected={statusFilter === st} class="tab {statusFilter === st ? 'tab--active' : ''}" onclick={() => { statusFilter = st; refilter(); }}>
          {st[0].toUpperCase()}{st.slice(1)}
        </button>
      {/each}
    </div>
    <select class="risk-select" bind:value={riskFilter} onchange={refilter}>
      <option value="all">All risk levels</option>
      {#each RISK_LEVELS as r (r)}<option value={r}>{r.replace("_", " ")}</option>{/each}
    </select>
  </div>

  <!-- ─── List ─── -->
  {#if loading}
    <div class="list">
      {#each { length: 5 } as _, i (i)}
        <div class="skel-card" style="animation-delay:{i * 60}ms">
          <div class="skel skel--sm"></div>
          <div class="skel skel--md" style="margin-top:6px"></div>
        </div>
      {/each}
    </div>
  {:else if requests.length === 0}
    <div class="empty">
      <h2 class="empty__title">No {statusFilter === "all" ? "" : statusFilter + " "}approval requests</h2>
      <p class="empty__body">Requests appear here when a migration's risk level requires reviewer sign-off under the connection's governance policy.</p>
    </div>
  {:else}
    <div class="list" role="list">
      {#each requests as req (req.id)}
        <button class="card" onclick={() => openDetail(req)}>
          <div class="card__body">
            <div class="card__meta-row">
              <span class="pill pill--{req.status}">{req.status}</span>
              <span class="pill pill--risk-{req.risk_level}">{req.risk_level.replace("_", " ")}</span>
              <span class="approvals-count">{req.received_approvals}/{req.required_approvals} approvals</span>
            </div>
            <p class="card__reason">{req.reason}</p>
            <div class="card__meta">
              <span>Requested {fmtDate(req.created_at)}</span>
              {#if req.expires_at}<span>· expires {fmtDate(req.expires_at)}</span>{/if}
              {#if req.reviewers.length > 0}<span>· {req.reviewers.length} review{req.reviewers.length !== 1 ? "s" : ""}</span>{/if}
            </div>
          </div>
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="chevron"><path d="M5 2l5 5-5 5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
      {/each}
    </div>
    {#if requests.length < total}
      <button class="btn btn--ghost load-more" onclick={() => load(false)} disabled={loadingMore}>
        {#if loadingMore}<span class="spin"></span>Loading…{:else}Load more{/if}
      </button>
    {/if}
  {/if}
</div>

<!-- ─── Detail drawer ─── -->
{#if selected}
  <div class="modal-backdrop" role="presentation" tabindex="-1" onclick={closeDetail} onkeydown={(e) => e.key === "Escape" && closeDetail()}>
    <div class="drawer" role="dialog" aria-modal="true" tabindex="-1" onclick={(e) => e.stopPropagation()} onkeydown={(e) => e.stopPropagation()}>
      <div class="drawer__head">
        <div>
          <h2 class="drawer__title">Approval request</h2>
          <a class="drawer__mig-link" href={migrationUrl(selected.migration_id)}>View migration →</a>
        </div>
        <button class="btn btn--ghost btn--icon" onclick={closeDetail} aria-label="Close">
          <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>
        </button>
      </div>

      <div class="drawer__body">
        <div class="drawer__meta-row">
          <span class="pill pill--{selected.status}">{selected.status}</span>
          <span class="pill pill--risk-{selected.risk_level}">{selected.risk_level.replace("_", " ")}</span>
          <span class="approvals-count">{selected.received_approvals}/{selected.required_approvals} approvals</span>
        </div>

        <div class="field-block">
          <span class="field-label">Reason</span>
          <p class="field-text">{selected.reason}</p>
        </div>

        <div class="meta-grid">
          <div class="meta-item"><span class="meta-label">Requested</span><span class="meta-val">{fmtDateLong(selected.created_at)}</span></div>
          {#if selected.expires_at}<div class="meta-item"><span class="meta-label">Expires</span><span class="meta-val">{fmtDateLong(selected.expires_at)}</span></div>{/if}
          <div class="meta-item"><span class="meta-label">Updated</span><span class="meta-val">{fmtDateLong(selected.updated_at)}</span></div>
        </div>

        {#if selected.reviewers.length > 0}
          <div class="field-block">
            <span class="field-label">Reviewer decisions</span>
            <div class="reviewers">
              {#each selected.reviewers as rev (rev.id)}
                <div class="reviewer-row">
                  <span class="pill pill--{rev.decision === 'approved' ? 'approved' : 'rejected'}">{rev.decision}</span>
                  {#if rev.comment}<span class="reviewer-comment">{rev.comment}</span>{/if}
                  <span class="reviewer-date">{fmtDate(rev.created_at)}</span>
                </div>
              {/each}
            </div>
          </div>
        {/if}

        {#if !isReadOnly && selected.status === "pending"}
          <div class="review-actions">
            {#if !showRejectField}
              <button class="btn btn--primary" onclick={approve} disabled={reviewBusy}>
                {#if reviewBusy}<span class="spin"></span>Approving…{:else}Approve{/if}
              </button>
              <button class="btn btn--danger" onclick={() => (showRejectField = true)} disabled={reviewBusy}>Reject</button>
            {:else}
              <div class="reject-field">
                <textarea class="field__textarea" bind:value={rejectComment} placeholder="Reason for rejection (required)…" rows={3}></textarea>
                <div class="reject-field__actions">
                  <button class="btn btn--ghost" onclick={() => (showRejectField = false)}>Cancel</button>
                  <button class="btn btn--danger" onclick={reject} disabled={reviewBusy || !rejectComment.trim()}>
                    {#if reviewBusy}<span class="spin"></span>Rejecting…{:else}Confirm reject{/if}
                  </button>
                </div>
              </div>
            {/if}
          </div>

          <button class="link-btn link-btn--danger" onclick={() => (confirmCancel = true)}>Withdraw this request</button>

          {#if confirmCancel}
            <div class="cancel-panel">
              <div class="field">
                <label class="field__label" for="cancel-reason">Cancellation reason <span class="field__required">required</span></label>
                <input id="cancel-reason" class="field__input" bind:value={cancelReason} placeholder="Why withdraw this…" maxlength="500" />
              </div>
              <div class="cancel-panel__actions">
                <button class="btn btn--ghost" onclick={() => (confirmCancel = false)}>Never mind</button>
                <button class="btn btn--danger" onclick={cancelRequest} disabled={cancelling || !cancelReason.trim()}>
                  {#if cancelling}<span class="spin"></span>Withdrawing…{:else}Withdraw{/if}
                </button>
              </div>
            </div>
          {/if}
        {/if}

        <!-- ─── Comments thread ─── -->
        <div class="field-block">
          <span class="field-label">Discussion</span>
          {#if commentsLoading}
            <p class="empty-note">Loading comments…</p>
          {:else if comments.length === 0}
            <p class="empty-note">No comments yet.</p>
          {:else}
            <div class="comments">
              {#each comments as c (c.id)}
                <div class="comment">
                  <p class="comment__body">{c.comment}</p>
                  <span class="comment__date">{fmtDate(c.created_at)}</span>
                </div>
              {/each}
            </div>
          {/if}
          {#if !isReadOnly}
            <div class="comment-form">
              <input class="field__input" bind:value={newComment} placeholder="Add a comment…" maxlength="4000"
                onkeydown={(e) => e.key === "Enter" && submitComment()} />
              <button class="btn btn--sm btn--primary" onclick={submitComment} disabled={submittingComment || !newComment.trim()}>
                {#if submittingComment}<span class="spin"></span>{:else}Post{/if}
              </button>
            </div>
          {/if}
        </div>
      </div>
    </div>
  </div>
{/if}

<style>
  .pg { max-width: 900px; margin: 0 auto; padding: 1.75rem 1.75rem 5rem; display: flex; flex-direction: column; gap: 1rem; }

  .pg__header { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
  .pg__title { font-family: var(--font-mono); font-size: 1.375rem; font-weight: 700; color: var(--text-primary); letter-spacing: -0.025em; margin: 0 0 3px; }
  .pg__subtitle { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }

  .section-hint { font-size: 0.8125rem; color: var(--text-muted); line-height: 1.6; margin: -0.5rem 0 0; max-width: 70ch; }

  .filters { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; flex-wrap: wrap; border-bottom: 2px solid var(--border); }
  .tabs { display: flex; overflow-x: auto; scrollbar-width: none; }
  .tabs::-webkit-scrollbar { display: none; }
  .tab { display: inline-flex; align-items: center; gap: 7px; padding: .5rem 1rem; font-size: 0.8125rem; font-weight: 500; color: var(--text-muted); background: none; border: none; border-bottom: 2px solid transparent; margin-bottom: -2px; cursor: pointer; white-space: nowrap; font-family: var(--font-sans); transition: color .15s, border-color .15s; }
  .tab:hover { color: var(--text-primary); }
  .tab--active { color: var(--brand); border-bottom-color: var(--brand); font-weight: 600; }
  .risk-select { font-size: 0.75rem; padding: 4px 8px; border-radius: 6px; border: 1px solid var(--border); background: var(--surface-subtle); color: var(--text-secondary); font-family: var(--font-sans); margin-bottom: 4px; }

  .list { display: flex; flex-direction: column; }
  .card {
    display: flex; align-items: center; gap: 0.75rem; width: 100%; text-align: left;
    background: var(--surface); border: 1px solid var(--border); margin-top: -1px;
    padding: 0.875rem 1rem; cursor: pointer; font-family: var(--font-sans); transition: border-color .15s;
  }
  .list .card:first-child { border-radius: 12px 12px 0 0; margin-top: 0; }
  .list .card:last-child { border-radius: 0 0 12px 12px; }
  .list .card:only-child { border-radius: 12px; }
  .card:hover { z-index: 1; border-color: var(--border-strong); background: var(--surface-subtle); }
  .card__body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 5px; }
  .card__meta-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
  .card__reason { font-size: 0.875rem; color: var(--text-primary); margin: 0; line-height: 1.4; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .card__meta { display: flex; gap: 4px; font-size: 0.75rem; color: var(--text-muted); }
  .chevron { color: var(--text-muted); flex-shrink: 0; }

  .approvals-count { font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono); }

  .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 0.6875rem; font-weight: 700; border: 1px solid; text-transform: capitalize; }
  .pill--pending { color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .pill--approved { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .pill--rejected { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }
  .pill--cancelled { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .pill--expired { color: var(--warning); background: var(--warning-subtle); border-color: var(--warning-border); }
  .pill--risk-safe { color: var(--success); background: var(--success-subtle); border-color: var(--success-border); }
  .pill--risk-normal { color: var(--text-muted); background: var(--surface-subtle); border-color: var(--border); }
  .pill--risk-risky { color: var(--warning); background: var(--warning-subtle); border-color: var(--warning-border); }
  .pill--risk-destructive, .pill--risk-security_sensitive { color: var(--error); background: var(--error-subtle); border-color: var(--error-border); }

  .btn { display: inline-flex; align-items: center; gap: 6px; padding: 0.4375rem 0.875rem; border-radius: 8px; font-size: 0.8125rem; font-weight: 600; cursor: pointer; font-family: var(--font-sans); border: 1px solid transparent; transition: all .15s; white-space: nowrap; }
  .btn:disabled { opacity: .45; cursor: not-allowed; }
  .btn--icon { padding: 0.4375rem; }
  .btn--sm { padding: 0.3125rem 0.625rem; font-size: 0.75rem; }
  .btn--primary { background: var(--brand); color: #fff; border-color: var(--brand); }
  .btn--primary:hover:not(:disabled) { background: var(--brand-hover); border-color: var(--brand-hover); }
  .btn--ghost { background: transparent; color: var(--text-secondary); border-color: var(--border); }
  .btn--ghost:hover:not(:disabled) { background: var(--surface-subtle); border-color: var(--border-strong); }
  .btn--danger { background: var(--error-subtle); color: var(--error); border-color: var(--error-border); }
  .btn--danger:hover:not(:disabled) { background: color-mix(in oklab, var(--error) 15%, transparent); }

  .link-btn { background: none; border: none; padding: 0; font-size: 0.75rem; cursor: pointer; font-family: var(--font-sans); text-decoration: underline; text-underline-offset: 2px; align-self: flex-start; }
  .link-btn--danger { color: var(--error); }

  .load-more { align-self: center; margin-top: 0.5rem; }

  .empty { display: flex; flex-direction: column; align-items: center; gap: 0.875rem; padding: 4.5rem 2rem; text-align: center; }
  .empty__title { font-size: 1.0625rem; font-weight: 700; color: var(--text-primary); margin: 0; font-family: var(--font-mono); }
  .empty__body { font-size: 0.875rem; color: var(--text-muted); margin: 0; max-width: 44ch; line-height: 1.6; }
  .empty-note { font-size: 0.8125rem; color: var(--text-muted); margin: 0; }

  .skel-card { padding: 1rem 1.25rem; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; margin-bottom: 6px; }
  .skel { border-radius: 4px; background: linear-gradient(90deg, var(--surface-subtle) 25%, var(--border) 50%, var(--surface-subtle) 75%); background-size: 200% 100%; animation: shimmer 1.6s ease-in-out infinite; }
  .skel--sm { height: 12px; width: 40%; }
  .skel--md { height: 16px; width: 65%; }

  /* ─── Drawer ─── */
  .modal-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,.48); z-index: var(--z-modal); display: flex; align-items: stretch; justify-content: flex-end; backdrop-filter: blur(3px); }
  .drawer { background: var(--surface); border-left: 1px solid var(--border); width: 100%; max-width: 480px; display: flex; flex-direction: column; box-shadow: var(--shadow-xl); }
  .drawer__head { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; padding: 1.25rem 1.5rem; border-bottom: 1px solid var(--border); }
  .drawer__title { font-size: 1rem; font-weight: 700; color: var(--text-primary); margin: 0 0 2px; font-family: var(--font-mono); }
  .drawer__mig-link { font-size: 0.75rem; color: var(--brand); text-decoration: none; }
  .drawer__body { flex: 1; overflow-y: auto; padding: 1.25rem 1.5rem; display: flex; flex-direction: column; gap: 1.125rem; }
  .drawer__meta-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }

  .field-block { display: flex; flex-direction: column; gap: 6px; }
  .field-label { font-size: 0.625rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.07em; color: var(--text-muted); }
  .field-text { font-size: 0.875rem; color: var(--text-primary); margin: 0; line-height: 1.6; }

  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 0.75rem; }
  .meta-item { display: flex; flex-direction: column; gap: 2px; }
  .meta-label { font-size: 0.625rem; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--text-muted); }
  .meta-val { font-size: 0.8125rem; color: var(--text-primary); }

  .reviewers { display: flex; flex-direction: column; gap: 6px; }
  .reviewer-row { display: flex; align-items: center; gap: 8px; font-size: 0.8125rem; flex-wrap: wrap; }
  .reviewer-comment { color: var(--text-secondary); flex: 1; min-width: 0; }
  .reviewer-date { color: var(--text-muted); font-size: 0.75rem; margin-left: auto; }

  .review-actions { display: flex; gap: 8px; }
  .reject-field { display: flex; flex-direction: column; gap: 8px; width: 100%; }
  .reject-field__actions { display: flex; justify-content: flex-end; gap: 6px; }

  .cancel-panel { display: flex; flex-direction: column; gap: 0.75rem; padding: 0.875rem; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; }
  .cancel-panel__actions { display: flex; justify-content: flex-end; gap: 6px; }

  .comments { display: flex; flex-direction: column; gap: 8px; max-height: 220px; overflow-y: auto; }
  .comment { padding: 0.625rem 0.75rem; background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; }
  .comment__body { font-size: 0.8125rem; color: var(--text-primary); margin: 0 0 4px; line-height: 1.5; }
  .comment__date { font-size: 0.6875rem; color: var(--text-muted); }
  .comment-form { display: flex; gap: 6px; margin-top: 4px; }
  .comment-form .field__input { flex: 1; }

  .field { display: flex; flex-direction: column; gap: 5px; }
  .field__label { font-size: 0.75rem; font-weight: 600; color: var(--text-secondary); display: flex; align-items: center; gap: 5px; }
  .field__required { font-size: 0.5625rem; font-weight: 700; text-transform: uppercase; letter-spacing: .06em; padding: 1px 5px; border-radius: 3px; border: 1px solid; color: var(--brand); background: var(--brand-subtle); border-color: var(--brand-border); }
  .field__input { padding: 0.4375rem 0.75rem; font-family: var(--font-sans); font-size: 0.875rem; color: var(--text-primary); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; outline: none; }
  .field__input:focus { border-color: var(--brand); background: var(--surface); }
  .field__textarea { padding: 0.5rem 0.75rem; font-family: var(--font-sans); font-size: 0.8125rem; line-height: 1.5; color: var(--text-primary); background: var(--surface-subtle); border: 1px solid var(--border); border-radius: 8px; outline: none; resize: vertical; }
  .field__textarea:focus { border-color: var(--error-border); background: var(--surface); }

  .spin { width: 13px; height: 13px; border: 1.5px solid rgba(255,255,255,.3); border-top-color: #fff; border-radius: 50%; animation: rotate .6s linear infinite; flex-shrink: 0; }
  .spinning { animation: rotate .8s linear infinite; }
  @keyframes rotate { to { transform: rotate(360deg); } }
  @keyframes shimmer { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

  @media (max-width: 640px) {
    .pg { padding: 1rem 1rem 3rem; }
    .drawer { max-width: 100%; }
    .meta-grid { grid-template-columns: 1fr; }
  }
</style>
