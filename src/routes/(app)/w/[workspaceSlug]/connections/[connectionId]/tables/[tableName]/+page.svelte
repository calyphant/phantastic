<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import type { SchemaTableDetails } from "$lib/api";
  import DataTab from "$lib/components/DataTab.svelte";
  import SchemaTab from "$lib/components/SchemaTab.svelte";
  import AiExplainPanel from "$lib/components/ai/AiExplainPanel.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn        = $derived($page.data?.connection);
  const slug        = $derived($page.data?.workspaceSlug ?? "");
  const connId      = $derived($page.data?.connectionId ?? "");
  const tableName   = $derived($page.params.tableName ?? "");
  const isReadOnly  = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  // ── Active tab ──
  type Tab = "data" | "schema";
  let activeTab = $state<Tab>("data");

  // ── Schema details (owned here so AiExplainPanel can receive them) ──
  let schemaDetails  = $state<SchemaTableDetails | null>(null);
  let schemaLoading  = $state(false);
  let schemaLoaded   = $state(false);
  let exportSql      = $state<string | null>(null);

  async function loadSchema() {
    if (schemaLoading || !connId || !tableName) return;
    schemaLoading = true;
    try {
      const res = await api.engine.schema.table(connId, tableName);
      if (res.ok) {
        schemaDetails = res.data;
        schemaLoaded  = true;
        // Also fetch export SQL for AI context (best-effort)
        const exp = await api.engine.schema.exportTable(connId, tableName);
        if (exp.ok && exp.data.sql) exportSql = exp.data.sql;
      } else {
        toast.error("Failed to load schema", res.error.error);
      }
    } finally {
      schemaLoading = false;
    }
  }

  // Load schema when tab switches to schema (lazy, once)
  $effect(() => {
    if (activeTab === "schema" && !schemaLoaded && !schemaLoading) {
      loadSchema();
    }
  });

  // ── AI Explain panel ──
  let explainOpen = $state(false);

  // ── Page title ──
  const pageTitle = $derived(`${tableName} — ${conn?.name ?? "Connection"}`);
</script>

<svelte:head>
  <title>{pageTitle}</title>
</svelte:head>

<div class="table-shell">

  <!-- ── Tab bar ── -->
  <div class="tab-bar">
    <div class="tab-bar__identity">
      <div class="tab-bar__icon">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <rect x="0.5" y="0.5" width="12" height="12" rx="1.5" stroke="var(--dv-table)" stroke-width="1"/>
          <path d="M0.5 4.5h12M4.5 4.5v8" stroke="var(--dv-table)" stroke-width="1"/>
        </svg>
      </div>
      <span class="tab-bar__name">{tableName}</span>
      {#if isReadOnly}
        <span class="ro-chip">
          <svg width="9" height="9" viewBox="0 0 9 9" fill="none">
            <rect x="0.5" y="3.5" width="8" height="5" rx="1" stroke="currentColor" stroke-width="0.8"/>
            <path d="M2 3.5V2.5a2.5 2.5 0 0 1 5 0v1" stroke="currentColor" stroke-width="0.8" stroke-linecap="round"/>
          </svg>
          Read-only
        </span>
      {/if}
    </div>

    <nav class="tab-bar__tabs" aria-label="Table sections">
      <button
        type="button"
        class="tab-btn"
        class:tab-btn--active={activeTab === "data"}
        onclick={() => (activeTab = "data")}
      >
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <rect x="0.5" y="0.5" width="12" height="12" rx="1.5" stroke="currentColor" stroke-width="1"/>
          <path d="M0.5 4.5h12M4.5 4.5v8" stroke="currentColor" stroke-width="1"/>
        </svg>
        Data
      </button>
      <button
        type="button"
        class="tab-btn"
        class:tab-btn--active={activeTab === "schema"}
        onclick={() => (activeTab = "schema")}
      >
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <rect x="0.5" y="0.5" width="12" height="4" rx="1" stroke="currentColor" stroke-width="1"/>
          <rect x="0.5" y="7" width="5.5" height="4" rx="1" stroke="currentColor" stroke-width="1"/>
          <rect x="7" y="7" width="5.5" height="4" rx="1" stroke="currentColor" stroke-width="1"/>
        </svg>
        Schema
        {#if schemaLoading}
          <span class="tab-spinner"></span>
        {/if}
      </button>
    </nav>

    <!-- Schema tab actions (only visible when schema tab is active) -->
    {#if activeTab === "schema"}
      <div class="tab-bar__actions">
        <button
          type="button"
          class="action-btn action-btn--refresh"
          onclick={loadSchema}
          disabled={schemaLoading}
          title="Refresh schema"
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none" class:spinning={schemaLoading}>
            <path d="M11 6.5A4.5 4.5 0 1 1 6.5 2M11 2v3H8" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>
          </svg>
          Refresh
        </button>
        <button
          type="button"
          class="action-btn action-btn--ai"
          onclick={() => (explainOpen = true)}
          disabled={schemaLoading || !schemaLoaded}
          title="Explain this table with AI"
        >
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <circle cx="6.5" cy="6.5" r="5.5" stroke="currentColor" stroke-width="1"/>
            <path d="M6.5 4v3.5M6.5 9v.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>
            <circle cx="6.5" cy="6.5" r="2" stroke="currentColor" stroke-width="0.7" stroke-dasharray="1.5 1.2"/>
          </svg>
          Explain with AI
        </button>
      </div>
    {/if}
  </div>

  <!-- ── Tab content ── -->
  <div class="tab-content">
    {#if activeTab === "data"}
      <DataTab
        {connId}
        {tableName}
        {slug}
        {isReadOnly}
      />
    {:else}
      <SchemaTab
        {connId}
        {tableName}
        {slug}
        workspaceSlug={slug}
        {isReadOnly}
        details={schemaDetails}
        loading={schemaLoading}
        onrefresh={loadSchema}
      />
    {/if}
  </div>
</div>

<!-- AI Explain panel — slides in over Schema tab -->
<AiExplainPanel
  open={explainOpen}
  onclose={() => (explainOpen = false)}
  {tableName}
  connectionId={connId}
  workspaceSlug={slug}
  tableDetails={schemaDetails}
  {exportSql}
/>

<style>
  .table-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--bg);
  }

  /* ── Tab bar ── */
  .tab-bar {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    padding: 0 1.25rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    flex-shrink: 0;
    min-height: 48px;
    flex-wrap: wrap;
  }

  .tab-bar__identity {
    display: flex;
    align-items: center;
    gap: 7px;
    padding-right: 1rem;
    border-right: 1px solid var(--border);
    margin-right: 0.25rem;
  }

  .tab-bar__icon {
    display: flex;
    align-items: center;
  }

  .tab-bar__name {
    font-family: var(--font-mono);
    font-size: 0.9375rem;
    font-weight: 700;
    color: var(--text-primary);
    letter-spacing: -0.02em;
    white-space: nowrap;
  }

  .ro-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--warning-subtle);
    color: var(--warning);
    border: 1px solid var(--warning-border);
    font-size: 0.5625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    flex-shrink: 0;
  }

  /* Tabs */
  .tab-bar__tabs {
    display: flex;
    align-items: center;
    gap: 0;
  }

  .tab-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0 1rem;
    height: 48px;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    cursor: pointer;
    white-space: nowrap;
    transition: color 0.15s, border-color 0.15s;
    position: relative;
  }

  .tab-btn:hover { color: var(--text-primary); }

  .tab-btn--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  .tab-spinner {
    width: 10px;
    height: 10px;
    border: 1.5px solid var(--border);
    border-top-color: var(--brand);
    border-radius: 50%;
    animation: spin 0.7s linear infinite;
  }

  @keyframes spin { to { transform: rotate(360deg); } }

  /* Tab bar actions */
  .tab-bar__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-left: auto;
  }

  .action-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.75rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    border: 1px solid var(--border);
    background: var(--surface);
    color: var(--text-secondary);
    cursor: pointer;
    transition: all 0.12s;
    white-space: nowrap;
  }

  .action-btn:hover:not(:disabled) {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .action-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .action-btn--ai {
    color: var(--pulse);
    border-color: var(--pulse-border);
    background: var(--pulse-subtle);
  }

  .action-btn--ai:hover:not(:disabled) {
    background: color-mix(in oklab, var(--pulse) 12%, transparent);
    border-color: var(--pulse);
  }

  .spinning {
    animation: spin 0.7s linear infinite;
  }

  /* ── Tab content ── */
  .tab-content {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
</style>
