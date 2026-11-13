<!-- src/routes/admin/audit/+page.svelte -->
<script lang="ts">
  import { onMount } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type { AdminAuditLog } from "#lib/api/index.ts";

  const api = createCalyphantApi({});

  let logs = $state<AdminAuditLog[]>([]);
  let loading = $state(true);
  let error = $state("");

  let filterUserId = $state("");
  let filterAction = $state("");
  let limit = $state(50);
  let offset = $state(0);

  let expandedId = $state<string | null>(null);
  let searching = $state(false);

  async function load() {
    searching = true;
    const res = await api.platform.admin.listAuditLogs({
      filter_user_id: filterUserId || undefined,
      action: filterAction || undefined,
      limit,
      offset,
    });
    if (res.ok) {
      logs = res.data.logs ?? [];
      error = "";
    } else {
      error = res.error.error;
    }
    loading = false;
    searching = false;
  }

  onMount(load);

  function handleSearch() {
    offset = 0;
    load();
  }

  function handleClear() {
    filterUserId = "";
    filterAction = "";
    offset = 0;
    load();
  }

  function formatDate(iso: string) {
    return new Date(iso).toLocaleString("en-US", {
      month: "short", day: "numeric", hour: "2-digit", minute: "2-digit",
    });
  }

  function actionColor(action: string) {
    if (action.includes("delete") || action.includes("ban")) return "error";
    if (action.includes("create") || action.includes("register")) return "success";
    if (action.includes("update") || action.includes("patch")) return "brand";
    return "neutral";
  }

  // The API says the diff's structure varies by action (admin.md). Some actions record
  // `{ before, after }`; others record any object, which is shown whole.
  function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  function diffSides(log: AdminAuditLog): {
    before: Record<string, unknown> | null;
    after: Record<string, unknown> | null;
    whole: Record<string, unknown> | null;
  } {
    const { before, after } = log.diff;
    if (isRecord(before) || isRecord(after)) {
      return {
        before: isRecord(before) && Object.keys(before).length > 0 ? before : null,
        after: isRecord(after) && Object.keys(after).length > 0 ? after : null,
        whole: null,
      };
    }
    return { before: null, after: null, whole: Object.keys(log.diff).length > 0 ? log.diff : null };
  }

  function hasDiff(log: AdminAuditLog) {
    const sides = diffSides(log);
    return sides.before !== null || sides.after !== null || sides.whole !== null;
  }
</script>

<svelte:head>
  <title>Audit Log — Admin</title>
</svelte:head>

<div class="page">
  <header class="page-header">
    <div>
      <h1 class="page-title">Audit Log</h1>
      <p class="page-sub">Every action, tracked. Sorted newest first.</p>
    </div>
  </header>

  <!-- Filters -->
  <div class="filter-bar">
    <div class="filter-group">
      <label class="filter-label" for="filter-user">User ID</label>
      <input
        id="filter-user"
        class="input filter-input"
        type="text"
        placeholder="Paste a user ID..."
        bind:value={filterUserId}
        onkeydown={(e) => e.key === "Enter" && handleSearch()}
      />
    </div>
    <div class="filter-group">
      <label class="filter-label" for="filter-action">Action</label>
      <input
        id="filter-action"
        class="input filter-input"
        type="text"
        placeholder="e.g. user.login, backup.create..."
        bind:value={filterAction}
        onkeydown={(e) => e.key === "Enter" && handleSearch()}
      />
    </div>
    <div class="filter-actions">
      <button class="btn btn-primary btn-sm" onclick={handleSearch} disabled={searching}>
        {searching ? "Searching…" : "Search"}
      </button>
      {#if filterUserId || filterAction}
        <button class="btn btn-ghost btn-sm" onclick={handleClear}>Clear</button>
      {/if}
    </div>
  </div>

  {#if loading}
    <div class="loading-rows">
      {#each Array(8) as _, i (i)}
        <div class="log-row log-row--skeleton">
          <div class="skeleton" style="height:10px;width:15%;border-radius:4px"></div>
          <div class="skeleton" style="height:10px;width:25%;border-radius:4px"></div>
          <div class="skeleton" style="height:10px;width:35%;border-radius:4px"></div>
          <div class="skeleton" style="height:10px;width:15%;border-radius:4px"></div>
        </div>
      {/each}
    </div>
  {:else if error}
    <div class="error-banner">{error}</div>
  {:else if logs.length === 0}
    <div class="empty-state">
      <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
        <rect x="6" y="8" width="28" height="24" rx="3" stroke="currentColor" stroke-width="1.5"/>
        <path d="M12 16h16M12 22h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
      <p>No audit logs match your filters.</p>
    </div>
  {:else}
    <div class="log-table">
      <div class="log-head">
        <span>Time</span>
        <span>Action</span>
        <span>Resource</span>
        <span>IP</span>
        <span>User</span>
      </div>
      {#each logs as log (log.id)}
        <div class="log-row" class:log-row--expanded={expandedId === log.id}>
          <button
            class="log-row__inner"
            onclick={() => (expandedId = expandedId === log.id ? null : log.id)}
            type="button"
            aria-expanded={expandedId === log.id}
          >
            <span class="log-time">{formatDate(log.created_at)}</span>
            <span class="log-action">
              <span class="badge badge-{actionColor(log.action)}">{log.action}</span>
            </span>
            <span class="log-resource">
              <span class="log-resource__type">{log.resource_type}</span>
              {#if log.resource_id}
                <code class="log-resource__id">{log.resource_id.slice(0, 8)}…</code>
              {/if}
            </span>
            <span class="log-ip">{log.ip_address || "—"}</span>
            <code class="log-uid">{log.user_id ? `${log.user_id.slice(0, 8)}…` : "system"}</code>
          </button>

          {#if expandedId === log.id && hasDiff(log)}
            {@const sides = diffSides(log)}
            <div class="log-diff">
              <div class="diff-cols">
                {#if sides.before}
                  <div class="diff-panel diff-panel--before">
                    <div class="diff-panel__label">Before</div>
                    <pre class="diff-code">{JSON.stringify(sides.before, null, 2)}</pre>
                  </div>
                {/if}
                {#if sides.after}
                  <div class="diff-panel diff-panel--after">
                    <div class="diff-panel__label">After</div>
                    <pre class="diff-code">{JSON.stringify(sides.after, null, 2)}</pre>
                  </div>
                {/if}
                {#if sides.whole}
                  <div class="diff-panel">
                    <div class="diff-panel__label">Recorded change</div>
                    <pre class="diff-code">{JSON.stringify(sides.whole, null, 2)}</pre>
                  </div>
                {/if}
              </div>
            </div>
          {:else if expandedId === log.id}
            <div class="log-diff">
              <p class="diff-empty">No diff data recorded for this action.</p>
            </div>
          {/if}
        </div>
      {/each}
    </div>

    <!-- Pagination -->
    <div class="pagination">
      <button
        class="btn btn-secondary btn-sm"
        onclick={() => { offset = Math.max(0, offset - limit); load(); }}
        disabled={offset === 0 || searching}
      >← Prev</button>
      <span class="pagination__info">
        Showing {offset + 1}–{offset + logs.length}
      </span>
      <button
        class="btn btn-secondary btn-sm"
        onclick={() => { offset += limit; load(); }}
        disabled={logs.length < limit || searching}
      >Next →</button>
    </div>
  {/if}
</div>

<style>
  .page {
    padding: 2rem;
    max-width: 1200px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .page-header { margin-bottom: 0; }
  .page-title { font-size: 1.5rem; font-weight: 700; color: var(--text-primary); margin: 0 0 4px; }
  .page-sub { font-size: 0.875rem; color: var(--text-muted); margin: 0; }

  .filter-bar {
    display: flex;
    gap: 1rem;
    flex-wrap: wrap;
    align-items: flex-end;
    padding: 1rem 1.25rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
  }

  .filter-group {
    display: flex;
    flex-direction: column;
    gap: 4px;
    flex: 1;
    min-width: 160px;
  }

  .filter-label {
    font-size: 0.6875rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    color: var(--text-muted);
  }

  .filter-input {
    height: 34px;
    font-size: 0.8125rem;
  }

  .filter-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }

  .loading-rows { display: flex; flex-direction: column; gap: 2px; }

  .log-table {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .log-head {
    display: grid;
    grid-template-columns: 140px 1fr 1fr 120px 100px;
    gap: 0;
    padding: 0.5rem 1rem;
    background: var(--surface-subtle);
    border-bottom: 1px solid var(--border);
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--text-muted);
  }

  .log-row {
    border-bottom: 1px solid var(--border);
  }

  .log-row:last-child { border-bottom: none; }

  .log-row--skeleton {
    padding: 0.75rem 1rem;
    display: flex;
    gap: 1rem;
    align-items: center;
    opacity: 0.6;
  }

  .log-row--expanded { background: color-mix(in oklab, var(--brand) 3%, var(--surface)); }

  .log-row__inner {
    width: 100%;
    display: grid;
    grid-template-columns: 140px 1fr 1fr 120px 100px;
    gap: 0;
    padding: 0.625rem 1rem;
    background: none;
    border: none;
    cursor: pointer;
    text-align: left;
    align-items: center;
    transition: background 0.1s;
  }

  .log-row__inner:hover { background: var(--surface-subtle); }

  .log-time { font-size: 0.75rem; color: var(--text-muted); font-family: var(--font-mono); }
  .log-resource { display: flex; align-items: center; gap: 6px; }
  .log-resource__type { font-size: 0.75rem; color: var(--text-secondary); }
  .log-resource__id { font-size: 0.6875rem; color: var(--text-muted); font-family: var(--font-mono); }
  .log-ip { font-size: 0.75rem; font-family: var(--font-mono); color: var(--text-muted); }
  .log-uid { font-size: 0.6875rem; font-family: var(--font-mono); color: var(--text-muted); }

  .log-diff {
    border-top: 1px solid var(--border);
    padding: 1rem;
    background: var(--surface-subtle);
  }

  .diff-cols { display: grid; grid-template-columns: 1fr 1fr; gap: 1rem; }

  .diff-panel { display: flex; flex-direction: column; gap: 6px; }
  .diff-panel__label {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.1em;
    color: var(--text-muted);
  }
  .diff-panel--before .diff-code { border-left: 2px solid var(--error); }
  .diff-panel--after .diff-code { border-left: 2px solid var(--success); }

  .diff-code {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    padding: 0.75rem;
    margin: 0;
    overflow-x: auto;
    max-height: 200px;
    overflow-y: auto;
  }

  .diff-empty {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
  }

  .pagination {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 1rem;
  }

  .pagination__info { font-size: 0.8125rem; color: var(--text-muted); }

  .error-banner {
    padding: 1rem;
    background: var(--error-subtle);
    border: 1px solid var(--error-border);
    border-radius: var(--radius-md);
    color: var(--error);
    font-size: 0.875rem;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4rem;
    color: var(--text-muted);
    text-align: center;
    font-size: 0.875rem;
  }

  @media (max-width: 768px) {
    .page { padding: 1rem; }
    .log-head { display: none; }
    .log-row__inner {
      grid-template-columns: 1fr;
      gap: 4px;
    }
    .diff-cols { grid-template-columns: 1fr; }
  }
</style>
