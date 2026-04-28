<style>
  .ws-schema {
    max-width: 960px;
  }

  .ws-schema h1 {
    font-size: 1.375rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 4px;
  }

  .ws-schema p {
    font-size: 0.8125rem;
    color: var(--text-secondary);
    margin: 0;
  }

  .ws-page-header {
    margin-bottom: 20px;
  }

  .schema-table-block:last-child .schema-row,
  .schema-table-block:last-child .schema-detail {
    border-bottom: 0;
  }

  :global(.schema-row:hover) {
    background: var(--surface-hover, rgba(255, 255, 255, 0.03));
  }

  .expand-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border: 0;
    border-radius: 999px;
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition:
      background 0.15s ease,
      color 0.15s ease;
  }

  .expand-button:hover {
    background: var(--surface-hover, rgba(255, 255, 255, 0.03));
    color: var(--text-primary);
  }

  .expand-button svg {
    transition: transform 0.15s ease;
  }

  .expand-button svg.expanded {
    transform: rotate(90deg);
  }

  .table-comment {
    margin-top: 4px;
    font-size: 0.75rem;
    color: var(--text-muted);
    line-height: 1.4;
  }

  .schema-detail {
    padding: 14px 18px 18px 56px;
    border-bottom: 1px solid var(--border);
    background: color-mix(in srgb, var(--surface) 82%, transparent);
  }

  .schema-detail-loading {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .schema-detail-error {
    color: var(--danger, #ef4444);
    font-size: 0.8125rem;
  }

  .schema-detail-header {
    display: flex;
    gap: 14px;
    flex-wrap: wrap;
    margin-bottom: 12px;
    color: var(--text-secondary);
    font-size: 0.75rem;
  }

  .schema-column-list {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .schema-column-pill {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
  }

  .schema-column-name {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .schema-column-type {
    font-size: 0.6875rem;
    color: var(--text-secondary);
    font-family: var(--font-mono);
  }

  .schema-column-badge {
    padding: 2px 6px;
    border-radius: 999px;
    background: rgba(99, 102, 241, 0.15);
    color: var(--accent);
    font-size: 0.625rem;
    font-weight: 700;
  }

  .schema-detail-footer {
    display: flex;
    gap: 14px;
    margin-top: 14px;
  }

  .schema-detail-footer a {
    font-size: 0.75rem;
    color: var(--accent);
    text-decoration: none;
  }
</style>

<script lang="ts">
  import Button from "$lib/components/Button.svelte";
  import EmptyState from "$lib/components/EmptyState.svelte";
  import Spinner from "$lib/components/Spinner.svelte";
  import ConfirmModal from "$lib/components/ConfirmModal.svelte";
  import { authState } from "$lib/states/auth.svelte";
  import { schemaState } from "$lib/states/schema.svelte";
  import { workspaceState } from "$lib/states/workspace.svelte";
  import { pushToast } from "$lib/states/notifications.svelte";
  import { toUserMessage, getErrorAction } from "$lib/api/errors";
  import * as schema from "$lib/api/schema";
  import type { SqlPreviewResponse, TableKind, WorkspaceSummary } from "$lib/api/types";

  let { data }: { data: { workspace: WorkspaceSummary } } = $props();

  const connectionId = $derived(workspaceState.currentConnectionId);
  const isReadOnly = $derived(workspaceState.isReadOnly);
  const workspaceBase = $derived(`/${data.workspace.id}`);

  let schemaFilter = $state("public");
  let kindFilter = $state<TableKind | "all">("all");
  let search = $state("");
  let expandedTables = $state<string[]>([]);

  let _showCreate = $state(false);
  let _newTableName = $state("");
  let _creating = $state(false);

  let dropTarget = $state<string | null>(null);
  let dropPreview = $state<SqlPreviewResponse | null>(null);
  let dropping = $state(false);

  // ── FIX: Track the last loaded context to detect real changes ──────────────
  // The old $effect read schemaState reactive properties (loading, tables) inside
  // the effect body, causing schemaState.load() to trigger its own re-run
  // → infinite polling loop. We now guard with explicit previous-value tracking
  // so the effect only fires when connectionId, accessToken, or schemaFilter
  // genuinely changes — not when schemaState mutates internally.
  let _lastLoadedKey = $state<string | null>(null);

  $effect(() => {
    const conn = connectionId;
    const token = authState.accessToken;
    const filterVal = schemaFilter;

    if (!conn || !token) return;

    // Build a stable key from the things that should actually trigger a reload.
    // schemaState properties are intentionally NOT read here — reading them
    // would re-subscribe this effect to schemaState mutations, recreating the loop.
    const key = `${conn}::${filterVal}`;
    if (key === _lastLoadedKey) return;

    _lastLoadedKey = key;

    // Configure the state before loading so ensureDetail calls that happen
    // immediately after (e.g. from already-expanded tables) use the right context.
    schemaState.configure(conn, token, filterVal);
    void schemaState.load(conn, token, filterVal);
  });

  // ── Lazy-load details for already-expanded tables after a schema refresh ───
  // This effect is intentionally narrow: it only reads expandedTables and the
  // detail/loading maps — it does NOT call schemaState.load(), so it cannot
  // contribute to the polling loop.
  $effect(() => {
    const conn = connectionId;
    const token = authState.accessToken;
    if (!conn || !token) return;

    for (const tableName of expandedTables) {
      if (!schemaState.details[tableName] && !schemaState.detailLoading[tableName]) {
        void schemaState.ensureDetail(tableName);
      }
    }
  });

  // ── Prune expandedTables when the table list changes ──────────────────────
  $effect(() => {
    const validNames = new Set(schemaState.tables.map((t) => t.name));
    const next = expandedTables.filter((n) => validNames.has(n));
    // Only update if something was actually pruned to avoid a no-op mutation.
    if (next.length !== expandedTables.length) {
      expandedTables = next;
    }
  });

  const filteredTables = $derived(
    schemaState.tables.filter((table) => {
      if (kindFilter !== "all" && table.kind !== kindFilter) return false;
      if (search && !table.name.toLowerCase().includes(search.toLowerCase())) return false;
      return true;
    })
  );

  const expandedSet = $derived(new Set(expandedTables));

  function isExpanded(tableName: string): boolean {
    return expandedSet.has(tableName);
  }

  function formatRowEstimate(value: number | null): string {
    return value === null ? "—" : `~${value.toLocaleString()}`;
  }

  async function toggleTable(tableName: string) {
    if (isExpanded(tableName)) {
      expandedTables = expandedTables.filter((name) => name !== tableName);
      return;
    }
    expandedTables = [...expandedTables, tableName];
    await schemaState.ensureDetail(tableName);
  }

  async function exportSchema() {
    if (!connectionId || !authState.accessToken) return;
    const result = await schema.exportSchema(connectionId, schemaFilter, {
      token: authState.accessToken,
    });
    if (!result.ok) {
      pushToast({ level: "error", title: "Export failed" });
      return;
    }
    const url = URL.createObjectURL(result.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${schemaFilter}_schema.sql`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast({ level: "success", title: "Schema exported" });
  }

  async function initDrop(tableName: string) {
    if (!connectionId || !authState.accessToken) return;
    const result = await schema.dropTable(
      connectionId,
      tableName,
      { token: authState.accessToken },
      { dryRun: true }
    );
    if (!result.ok) {
      pushToast({ level: "error", title: toUserMessage(result.error) });
      return;
    }
    dropPreview = result.data;
    dropTarget = tableName;
  }

  async function confirmDrop() {
    if (!dropTarget || !dropPreview?.confirm_token || !connectionId || !authState.accessToken)
      return;
    dropping = true;
    const result = await schema.dropTable(
      connectionId,
      dropTarget,
      { token: authState.accessToken },
      { confirmed: true, confirmToken: dropPreview.confirm_token }
    );
    dropping = false;
    if (!result.ok) {
      const action = getErrorAction(result.error);
      if (action === "forbidden") pushToast({ level: "error", title: "Read-only connection." });
      else pushToast({ level: "error", title: toUserMessage(result.error) });
    } else {
      pushToast({ level: "success", title: `Table ${dropTarget} dropped` });
      schemaState.removeTable(dropTarget);
      expandedTables = expandedTables.filter((name) => name !== dropTarget);
    }
    dropTarget = null;
    dropPreview = null;
  }
</script>

<svelte:head><title>Schema — {data.workspace.name} — Calyphant</title></svelte:head>

<div class="ws-schema">
  <div
    class="ws-page-header"
    style="display:flex;justify-content:space-between;align-items:flex-start;"
  >
    <div>
      <h1>Schema</h1>
      <p>Tables, views, and materialized views in your database.</p>
    </div>
    <div style="display:flex;gap:8px;">
      <Button variant="secondary" size="sm" onclick={exportSchema}>Export SQL</Button>
      <a href="{workspaceBase}/schema/diff"><Button variant="secondary" size="sm">Diff</Button></a>
      {#if !isReadOnly}
        <Button variant="primary" size="sm" onclick={() => (_showCreate = true)}
          >Create table</Button
        >
      {/if}
    </div>
  </div>

  <div style="display:flex;gap:12px;margin-bottom:16px;flex-wrap:wrap;">
    <div style="display:flex;align-items:center;gap:6px;">
      <label for="schema-filter" style="font-size:0.75rem;color:var(--text-muted);">Schema:</label>
      <select
        id="schema-filter"
        bind:value={schemaFilter}
        style="padding:4px 8px;font-size:0.75rem;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);"
      >
        <option value="public">public</option>
      </select>
    </div>
    <div style="display:flex;align-items:center;gap:6px;">
      <label for="kind-filter" style="font-size:0.75rem;color:var(--text-muted);">Kind:</label>
      <select
        id="kind-filter"
        bind:value={kindFilter}
        style="padding:4px 8px;font-size:0.75rem;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);"
      >
        <option value="all">All</option>
        <option value="table">Tables</option>
        <option value="view">Views</option>
        <option value="materialized_view">Materialized views</option>
      </select>
    </div>
    <input
      type="text"
      bind:value={search}
      placeholder="Search tables…"
      style="flex:1;min-width:180px;padding:6px 10px;font-size:0.8125rem;background:var(--surface);border:1px solid var(--border);border-radius:6px;color:var(--text-primary);outline:none;"
    />
  </div>

  {#if schemaState.loading}
    <div style="display:flex;justify-content:center;padding:48px;"><Spinner size="md" /></div>
  {:else if schemaState.error}
    <EmptyState title="Schema unavailable" description={schemaState.error} />
  {:else if filteredTables.length === 0}
    <EmptyState
      title="No tables found"
      description={search ? "Try a different search term." : "This schema has no tables yet."}
    />
  {:else}
    <div
      style="background:var(--surface);border:1px solid var(--border);border-radius:12px;overflow:hidden;"
    >
      <div
        style="display:grid;grid-template-columns:40px minmax(0,1fr) 120px 100px 100px 40px;padding:8px 16px;font-size:0.6875rem;font-weight:600;color:var(--text-muted);text-transform:uppercase;letter-spacing:0.05em;border-bottom:1px solid var(--border);"
      >
        <span></span>
        <span>Name</span>
        <span>Kind</span>
        <span>Columns</span>
        <span>Rows (est)</span>
        <span></span>
      </div>
      {#each filteredTables as table (table.name)}
        {@const detail = schemaState.details[table.name]}
        {@const detailLoading = schemaState.detailLoading[table.name]}
        {@const detailError = schemaState.detailErrors[table.name]}
        <div class="schema-table-block">
          <div
            style="display:grid;grid-template-columns:40px minmax(0,1fr) 120px 100px 100px 40px;align-items:center;padding:10px 16px;border-bottom:1px solid var(--border);transition:background 0.1s;"
            class="schema-row"
          >
            <button
              class="expand-button"
              onclick={() => toggleTable(table.name)}
              aria-label={isExpanded(table.name)
                ? `Collapse ${table.name}`
                : `Expand ${table.name}`}
              aria-expanded={isExpanded(table.name)}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="2"
                class:expanded={isExpanded(table.name)}
              >
                <polyline points="9 18 15 12 9 6" />
              </svg>
            </button>
            <div style="min-width:0;">
              <a
                href="{workspaceBase}/schema/{table.name}"
                style="font-size:0.8125rem;font-weight:600;color:var(--text-primary);text-decoration:none;"
              >
                {table.name}
              </a>
              {#if table.comment}
                <p class="table-comment">{table.comment}</p>
              {/if}
            </div>
            <span style="font-size:0.6875rem;color:var(--text-muted);text-transform:capitalize;">
              {table.kind.replace("_", " ")}
            </span>
            <span style="font-size:0.8125rem;color:var(--text-secondary);">
              {#if detail}
                {detail.columns.length}
              {:else if detailLoading}
                <Spinner size="xs" />
              {:else}
                —
              {/if}
            </span>
            <span style="font-size:0.8125rem;color:var(--text-secondary);">
              {formatRowEstimate(table.row_count_estimate)}
            </span>
            {#if !isReadOnly}
              <button
                onclick={() => initDrop(table.name)}
                style="background:none;border:none;color:var(--text-muted);cursor:pointer;padding:2px;"
                title="Drop table"
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                >
                  <polyline points="3 6 5 6 21 6" />
                  <path d="M19 6l-2 14H7L5 6" />
                </svg>
              </button>
            {/if}
          </div>

          {#if isExpanded(table.name)}
            <div class="schema-detail">
              {#if detailLoading && !detail}
                <div class="schema-detail-loading">
                  <Spinner size="sm" />
                  <span>Loading columns…</span>
                </div>
              {:else if detailError}
                <p class="schema-detail-error">{detailError}</p>
              {:else if detail}
                <div class="schema-detail-header">
                  <span>{detail.columns.length} columns</span>
                  {#if detail.primary_key.length > 0}
                    <span>Primary key: {detail.primary_key.join(", ")}</span>
                  {/if}
                  {#if detail.indexes.length > 0}
                    <span>{detail.indexes.length} indexes</span>
                  {/if}
                </div>
                <div class="schema-column-list">
                  {#each detail.columns as column (column.name)}
                    <div class="schema-column-pill">
                      <span class="schema-column-name">{column.name}</span>
                      <span class="schema-column-type">{column.data_type}</span>
                      {#if column.is_primary_key}
                        <span class="schema-column-badge">PK</span>
                      {/if}
                    </div>
                  {/each}
                </div>
                <div class="schema-detail-footer">
                  <a href="{workspaceBase}/schema/{table.name}">Open table editor</a>
                  <a href="{workspaceBase}/data/{table.name}">View data</a>
                </div>
              {/if}
            </div>
          {/if}
        </div>
      {/each}
    </div>
  {/if}
</div>

<ConfirmModal
  open={dropTarget !== null}
  title="Drop table {dropTarget}?"
  description="This will permanently delete the table."
  sql={dropPreview?.sql ?? []}
  confirmLabel="Drop table"
  loading={dropping}
  onconfirm={confirmDrop}
  oncancel={() => {
    dropTarget = null;
    dropPreview = null;
  }}
/>