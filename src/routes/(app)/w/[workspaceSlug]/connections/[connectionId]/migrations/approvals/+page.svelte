<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { goto } from "$app/navigation";
  import { page } from "$app/stores";
  import { createCalyphantApi, type MigrationApprovalRequestStatus } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { createMigrationApprovalState } from "$lib/stores/migrations/approval.svelte";
  import { createMigrationDetailState } from "$lib/stores/migrations/detail.svelte";
  import MigrationApplyBlockerPanel from "$lib/components/migrations/MigrationApplyBlockerPanel.svelte";
  import MigrationApprovalWidget from "$lib/components/migrations/MigrationApprovalWidget.svelte";
  import MigrationDetailPanel from "$lib/components/migrations/MigrationDetailPanel.svelte";

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });
  const workspaceSlug =
    ($page.data.workspaceSlug as string) ?? ($page.params.workspaceSlug as string);
  const connectionId = ($page.data.connectionId as string) ?? ($page.params.connectionId as string);
  const connection = $derived($page.data.connection);
  const isReadOnly = $derived(connection?.capabilities?.privileges?.is_read_only === true);
  const role = $derived(
    ($page.data.user?.role as string | undefined) ??
      ($page.data.user?.workspace_role as string | undefined)
  );
  const reviewerDisabledReason = $derived(
    isReadOnly
      ? "This connection is read-only."
      : role === "viewer" || role === "guest"
        ? "You need reviewer permissions to act on approvals."
        : null
  );
  const context = {
    workspaceSlug,
    connectionId,
    api: api.engine.migrations,
    getToken: () => readAccessToken(),
  };
  const approval = createMigrationApprovalState(context);
  const detail = createMigrationDetailState(context);

  let statusFilter = $state<MigrationApprovalRequestStatus | "all">("pending");
  let limit = $state(25);
  let offset = $state(0);
  let selectedMigrationId = $state<string | null>(null);

  const queue = $derived(approval.queue.data);
  const hasPrevious = $derived(offset > 0);
  const hasNext = $derived(queue ? offset + queue.limit < queue.total : false);

  function queueParams() {
    return {
      limit,
      offset,
      status: statusFilter === "all" ? undefined : statusFilter,
    };
  }

  async function loadQueue() {
    await approval.loadQueue(queueParams());
  }

  async function selectMigration(migrationId: string) {
    selectedMigrationId = migrationId;
    await Promise.all([
      detail.load(migrationId),
      approval.loadStatus(migrationId),
      approval.loadComments(migrationId),
    ]);
    approval.startStatusPolling(migrationId);
  }

  async function previousPage() {
    if (!hasPrevious) return;
    offset = Math.max(0, offset - limit);
    await loadQueue();
  }

  async function nextPage() {
    if (!hasNext) return;
    offset += limit;
    await loadQueue();
  }

  onMount(() => void loadQueue());
  onDestroy(() => {
    approval.dispose();
    detail.dispose();
  });
</script>

<svelte:head><title>Migration approvals — {connection?.name ?? "Connection"}</title></svelte:head>

<div class="approvals-route">
  <a class="back" href="/w/{workspaceSlug}/connections/{connectionId}/migrations"
    >← Back to migrations</a
  >
  <section class="hero">
    <div>
      <p class="kicker">Approval queue</p>
      <h1>Review migration approvals.</h1>
      <p>Filter requests, inspect migration detail, add comments, and submit reviewer decisions.</p>
    </div>
    <button type="button" onclick={loadQueue} disabled={approval.queue.status === "loading"}>
      {approval.queue.status === "loading" ? "Refreshing…" : "Refresh queue"}
    </button>
  </section>

  <MigrationApplyBlockerPanel blocker={approval.blocker} />

  <section class="filters" aria-label="Approval filters">
    <label for="approval-status-filter">Status</label>
    <select
      id="approval-status-filter"
      bind:value={statusFilter}
      onchange={() => {
        offset = 0;
        void loadQueue();
      }}
    >
      <option value="pending">Pending</option>
      <option value="approved">Approved</option>
      <option value="rejected">Rejected</option>
      <option value="cancelled">Cancelled</option>
      <option value="expired">Expired</option>
      <option value="all">All</option>
    </select>
    <label for="approval-limit">Page size</label>
    <input
      id="approval-limit"
      type="number"
      min="1"
      max="100"
      bind:value={limit}
      onchange={() => {
        offset = 0;
        void loadQueue();
      }}
    />
  </section>

  <div class="grid">
    <section class="queue" aria-labelledby="queue-title">
      <h2 id="queue-title">Requests</h2>
      {#if approval.queue.status === "loading"}
        <p role="status">Loading approval requests…</p>
      {:else if approval.queue.status === "error"}
        <p role="alert">{approval.queue.error?.recovery.message}</p>
      {:else if approval.queue.status === "empty"}
        <p>No approval requests match this filter.</p>
      {:else if queue}
        <ul>
          {#each queue.items as request (request.id)}
            <li class:selected={selectedMigrationId === request.migration_id}>
              <button type="button" onclick={() => selectMigration(request.migration_id)}>
                <strong>{request.status}</strong>
                <span>{request.received_approvals}/{request.required_approvals} approvals</span>
                <span>{request.reason}</span>
              </button>
              <a
                href="/w/{workspaceSlug}/connections/{connectionId}/migrations/{request.migration_id}"
                >Open detail</a
              >
            </li>
          {/each}
        </ul>
        <footer>
          <button type="button" onclick={previousPage} disabled={!hasPrevious}>Previous</button>
          <span
            >{offset + 1}–{Math.min(offset + queue.items.length, queue.total)} of {queue.total}</span
          >
          <button type="button" onclick={nextPage} disabled={!hasNext}>Next</button>
        </footer>
      {/if}
    </section>

    <aside class="detail">
      {#if selectedMigrationId}
        <MigrationApprovalWidget
          state={approval}
          migrationId={selectedMigrationId}
          {reviewerDisabledReason}
        />
        <MigrationDetailPanel state={detail} />
      {:else}
        <p>Select an approval request to review its migration and comments.</p>
      {/if}
      <button
        type="button"
        onclick={() => goto(`/w/${workspaceSlug}/connections/${connectionId}/migrations`)}
      >
        Return to timeline
      </button>
    </aside>
  </div>
</div>

<style>
  .approvals-route {
    display: grid;
    gap: 1rem;
    padding: 1rem;
  }
  .back {
    width: max-content;
    color: #0f3b57;
    font-weight: 800;
    text-decoration: none;
  }
  .hero,
  .filters,
  .queue,
  .detail {
    border: 1px solid #dbe3ef;
    border-radius: 1rem;
    padding: 1rem;
    background: white;
  }
  .hero {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    background: linear-gradient(135deg, #f8f2e8, #eaf4f6);
  }
  .kicker {
    margin: 0 0 0.25rem;
    color: #b88746;
    text-transform: uppercase;
    letter-spacing: 0.12em;
    font-weight: 800;
    font-size: 0.75rem;
  }
  .filters {
    display: flex;
    flex-wrap: wrap;
    gap: 0.75rem;
    align-items: center;
  }
  .grid {
    display: grid;
    grid-template-columns: minmax(18rem, 0.9fr) minmax(0, 1.2fr);
    gap: 1rem;
  }
  ul {
    list-style: none;
    display: grid;
    gap: 0.5rem;
    padding: 0;
  }
  li {
    border: 1px solid #e2e8f0;
    border-radius: 0.75rem;
    padding: 0.5rem;
  }
  li.selected {
    border-color: #0f3b57;
    background: #f0f9ff;
  }
  li button {
    display: grid;
    gap: 0.25rem;
    width: 100%;
    text-align: left;
  }
  footer {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
    align-items: center;
  }
  h1,
  h2,
  p,
  ul {
    margin: 0;
  }
  select,
  input,
  button {
    border: 1px solid #cbd5e1;
    border-radius: 0.65rem;
    padding: 0.5rem 0.7rem;
    background: white;
  }
  @media (max-width: 800px) {
    .grid,
    .hero {
      grid-template-columns: 1fr;
      display: grid;
    }
  }
</style>
