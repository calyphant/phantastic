<style>
  .schema-page {
    padding: 1.5rem;
    max-width: 1100px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 1.25rem;
  }

  /* Header */
  .schema-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .schema-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
  }

  .schema-icon {
    width: 42px;
    height: 42px;
    border-radius: 10px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .schema-title {
    font-size: 1.25rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0 0 2px;
    letter-spacing: -0.02em;
  }

  .schema-sub {
    font-size: 0.8125rem;
    color: var(--text-muted);
    margin: 0;
    display: flex;
    align-items: center;
    gap: 5px;
  }

  .schema-name-chip {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    padding: 0 6px;
    border-radius: 4px;
  }

  .epoch-chip {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    background: var(--surface-subtle);
    color: var(--text-muted);
    border: 1px solid var(--border);
    padding: 0 6px;
    border-radius: 4px;
  }

  /* Pending changes banner */
  .pending-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.625rem;
    padding: 0.75rem 1rem;
    background: var(--warning-subtle);
    border: 1px solid var(--warning-border);
    border-radius: var(--radius-lg);
    color: var(--warning);
  }

  .pending-banner svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .pending-banner__body {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    min-width: 0;
  }

  .pending-banner__title {
    margin: 0;
    font-size: 0.8125rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .pending-banner__list {
    margin: 0;
    display: flex;
    flex-wrap: wrap;
    gap: 5px;
  }

  .pending-chip {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-secondary);
    background: var(--surface);
    border: 1px solid var(--border);
    padding: 1px 7px;
    border-radius: 999px;
  }

  .pending-chip__risk {
    margin-left: 4px;
    font-family: var(--font-sans);
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--warning);
    opacity: 0.85;
  }

  .pending-chip--more {
    color: var(--text-muted);
    font-family: var(--font-sans);
  }

  /* Snapshot result banner */
  .snapshot-banner {
    display: flex;
    align-items: flex-start;
    gap: 0.625rem;
    padding: 0.625rem 1rem;
    background: var(--success-subtle);
    border: 1px solid var(--success-border);
    border-radius: var(--radius-lg);
    color: var(--success);
    font-size: 0.8125rem;
  }

  .snapshot-banner svg {
    flex-shrink: 0;
    margin-top: 1px;
  }

  .snapshot-banner p {
    margin: 0;
    color: var(--text-secondary);
  }

  .snapshot-banner--degraded {
    background: var(--warning-subtle);
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .snapshot-id {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
  }

  .schema-header__actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .schema-select {
    padding: 0.375rem 0.625rem;
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    cursor: pointer;
    transition: border-color var(--duration-fast);
  }

  .schema-select:focus {
    border-color: var(--brand);
  }

  .icon-btn {
    width: 30px;
    height: 30px;
    border-radius: var(--radius-md);
    background: var(--surface);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-muted);
    cursor: pointer;
    transition:
      color var(--duration-fast),
      border-color var(--duration-fast);
    flex-shrink: 0;
  }

  .icon-btn:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }
  .icon-btn:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .icon-btn--spin svg {
    animation: spin 1s linear infinite;
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }

  .tool-link {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.375rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    font-family: var(--font-sans);
    color: var(--text-secondary);
    text-decoration: none;
    cursor: pointer;
    transition:
      color var(--duration-fast),
      border-color var(--duration-fast),
      background var(--duration-fast);
    white-space: nowrap;
  }

  .tool-link:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  .tool-link:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
    background: var(--surface-subtle);
  }

  /* Filter bar */
  .filter-bar {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .search-wrap {
    position: relative;
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 200px;
    max-width: 360px;
  }

  .search-icon {
    position: absolute;
    left: 10px;
    color: var(--text-muted);
    pointer-events: none;
  }

  .search-input {
    width: 100%;
    padding: 0.5rem 2rem 0.5rem 2rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    color: var(--text-primary);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-md);
    outline: none;
    transition:
      border-color var(--duration-fast),
      box-shadow var(--duration-fast);
  }

  .search-input:focus {
    border-color: var(--brand);
    box-shadow: 0 0 0 3px var(--focus-ring);
  }
  .search-input::placeholder {
    color: var(--text-muted);
  }

  .search-clear {
    position: absolute;
    right: 8px;
    background: none;
    border: none;
    cursor: pointer;
    color: var(--text-muted);
    padding: 3px;
    border-radius: 4px;
    display: flex;
    transition: color var(--duration-fast);
  }

  .search-clear:hover {
    color: var(--text-primary);
  }

  .kind-filters {
    display: flex;
    gap: 0.375rem;
    flex-wrap: wrap;
  }

  .kind-btn {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 0.3125rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-secondary);
    cursor: pointer;
    transition: all var(--duration-fast);
    font-family: var(--font-sans);
  }

  .kind-btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .kind-btn--active {
    background: var(--brand-subtle);
    border-color: var(--brand-border);
    color: var(--brand);
  }

  .kind-count {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    opacity: 0.7;
  }

  /* Table list */
  .table-list {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    overflow: hidden;
  }

  .table-skeleton {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 0.875rem 1.125rem;
    border-bottom: 1px solid var(--border);
  }

  .table-skeleton:last-child {
    border-bottom: none;
  }

  .table-skeleton__body {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .skeleton {
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 25%,
      var(--border) 50%,
      var(--surface-subtle) 75%
    );
    background-size: 200% 100%;
    animation: shimmer 1.5s ease-in-out infinite;
  }

  @keyframes shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .table-row {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    padding: 0.75rem 1.125rem;
    border-bottom: 1px solid var(--border);
    text-decoration: none;
    color: inherit;
    transition: background var(--duration-fast);
  }

  .table-row:last-child {
    border-bottom: none;
  }
  .table-row:hover {
    background: var(--surface-subtle);
  }

  .table-row__icon {
    width: 30px;
    height: 30px;
    border-radius: 7px;
    border: 1px solid;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .table-row__info {
    flex: 1;
    min-width: 0;
  }

  .table-row__name-row {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    margin-bottom: 2px;
  }

  .table-name {
    font-family: var(--font-mono);
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-primary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .table-row__meta {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .table-schema {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    color: var(--text-muted);
  }

  .table-row__right {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-shrink: 0;
  }

  .kind-chip {
    font-size: 0.625rem;
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    padding: 1px 6px;
    border-radius: 999px;
    border: 1px solid;
    white-space: nowrap;
  }

  .row-est {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    font-size: 0.6875rem;
    color: var(--text-muted);
    font-family: var(--font-mono);
    white-space: nowrap;
  }

  .table-row__arrow {
    color: var(--text-muted);
    opacity: 0;
    transition:
      opacity var(--duration-fast),
      transform var(--duration-fast);
  }

  .table-row:hover .table-row__arrow {
    opacity: 1;
    transform: translateX(2px);
  }

  /* Empty state */
  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    padding: 4.5rem 2rem;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg);
    text-align: center;
  }

  .empty-icon {
    opacity: 0.45;
  }

  .empty-title {
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    margin: 0;
  }

  .empty-sub {
    font-size: 0.875rem;
    color: var(--text-muted);
    margin: 0;
    max-width: 36ch;
  }

  .btn-clear-search {
    padding: 0.375rem 1rem;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 500;
    cursor: pointer;
    font-family: var(--font-sans);
  }

  .list-footer {
    font-size: 0.75rem;
    color: var(--text-muted);
    text-align: center;
    margin: 0;
    padding-top: 0.5rem;
  }

  @media (max-width: 640px) {
    .schema-page {
      padding: 1rem;
    }
    .schema-header {
      flex-direction: column;
      align-items: flex-start;
    }
    .schema-header__actions {
      flex-wrap: wrap;
    }
  }
</style>

<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/schema/+page.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { onMount, onDestroy } from "svelte";
  import { goto } from "$app/navigation";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import { workspaceScopedStatusMessage } from "$lib/utils/workspace-api-errors";
  import type {
    SchemaTableSummary,
    SchemaPendingMigrationSummary,
    SchemaProjectionBanner,
    SchemaSnapshotResponse,
  } from "$lib/api";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived($page.data?.workspaceSlug as string);
  const connId = $derived($page.data?.connectionId as string);

  type TableKind = "table" | "view" | "materialized_view";

  function normalizeKind(kind: string): TableKind {
    if (kind === "view" || kind === "materialized_view") return kind;
    return "table";
  }

  let tables = $state<SchemaTableSummary[]>([]);
  let total = $state(0);
  let loading = $state(true);
  const initialSchemaName = $page.url.searchParams.get("schema") ?? "public";
  let schemaName = $state(initialSchemaName);
  let availableSchemas = $state<string[]>([initialSchemaName]);
  let search = $state("");
  let filterKind = $state<"all" | TableKind>("all");
  let refreshing = $state(false);

  // Pending schema changes + projection banner — returned inline by tables(), no extra call needed.
  let pendingChanges = $state<SchemaPendingMigrationSummary[]>([]);
  let projectionBanner = $state<SchemaProjectionBanner | null>(null);

  // Schema epoch — informational only, read via a separate call (not part of the table list response).
  let schemaEpoch = $state<number | null>(null);

  // Snapshot capture — one-shot action, not wired to an editor/auto-migrate flow yet.
  let capturingSnapshot = $state(false);
  let lastSnapshot = $state<SchemaSnapshotResponse | null>(null);

  function scopedToast(status: number | undefined, fallbackTitle: string, fallbackMessage?: string) {
    const scoped = workspaceScopedStatusMessage(status);
    if (scoped) toast.error(scoped.title, scoped.message);
    else toast.error(fallbackTitle, fallbackMessage);
  }

  // Debounce timer for WS schema_changed events
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  async function loadTables(silent = false) {
    if (!silent) loading = true;
    else refreshing = true;
    try {
      const result = await api.engine.schema.tables(connId, { schema_name: schemaName });
      if (result.ok) {
        tables = result.data.tables ?? [];
        total = result.data.total ?? tables.length;
        pendingChanges = result.data.pending_schema_changes ?? [];
        projectionBanner = result.data.projection_banner ?? null;
      } else {
        if (!silent) scopedToast(result.meta.status, "Couldn't load tables", result.error.error ?? "Try again.");
      }
    } catch {
      if (!silent) toast.error("Network error loading schema");
    } finally {
      loading = false;
      refreshing = false;
    }
  }

  async function loadSchemas() {
    try {
      const result = await api.engine.schema.schemas(connId);
      if (result.ok && result.data.schemas.length) {
        availableSchemas = result.data.schemas;
        if (!availableSchemas.includes(schemaName)) {
          schemaName = availableSchemas[0];
        }
      }
    } catch {
      // fall back to whatever schemaName is already set — non-fatal
    }
  }

  function changeSchema(name: string) {
    if (name === schemaName) return;
    schemaName = name;
    const url = new URL($page.url);
    url.searchParams.set("schema", name);
    goto(url, { replaceState: true, keepFocus: true, noScroll: true });
    loadTables();
    loadSchemaEpoch();
  }

  async function loadSchemaEpoch() {
    try {
      const result = await api.engine.schema.schemaEpochs(connId, { schema_name: schemaName });
      if (result.ok) schemaEpoch = result.data.schema_epoch;
    } catch {
      // informational only — silent on failure
    }
  }

  async function captureSnapshot() {
    capturingSnapshot = true;
    try {
      const result = await api.engine.schema.createSnapshot(connId, { schema_name: schemaName });
      if (result.ok) {
        lastSnapshot = result.data;
        if (result.data.redis_available) {
          toast.success(
            "Snapshot captured",
            `${result.data.table_count} table${result.data.table_count === 1 ? "" : "s"} captured.`
          );
        } else {
          toast.warning(
            "Snapshot degraded",
            "Redis is unavailable — the snapshot wasn't persisted, so auto-migrate won't work for it."
          );
        }
      } else {
        scopedToast(result.meta.status, "Couldn't capture snapshot", result.error.error ?? "Try again.");
      }
    } catch {
      toast.error("Network error capturing snapshot");
    } finally {
      capturingSnapshot = false;
    }
  }

  // Listen for schema_changed events from parent WS (via page store broadcast)
  function handleSchemaChanged() {
    if (debounceTimer) clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => loadTables(true), 250);
  }

  // Filtered + searched tables
  const filtered = $derived(() => {
    let list = tables;
    if (filterKind !== "all") list = list.filter((t) => normalizeKind(t.kind) === filterKind);
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      list = list.filter((t) => t.name.toLowerCase().includes(q));
    }
    return list;
  });

  const counts = $derived(() => ({
    table: tables.filter((t) => normalizeKind(t.kind) === "table").length,
    view: tables.filter((t) => normalizeKind(t.kind) === "view").length,
    materialized_view: tables.filter((t) => normalizeKind(t.kind) === "materialized_view").length,
  }));

  function kindIcon(kind: TableKind): string {
    if (kind === "view")
      return `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1 7s2-4 6-4 6 4 6 4-2 4-6 4-6-4-6-4z" stroke="currentColor" stroke-width="1.2"/><circle cx="7" cy="7" r="1.5" stroke="currentColor" stroke-width="1.2"/></svg>`;
    if (kind === "materialized_view")
      return `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M1 7s2-4 6-4 6 4 6 4-2 4-6 4-6-4-6-4z" stroke="currentColor" stroke-width="1.2"/><circle cx="7" cy="7" r="1.5" fill="currentColor" stroke="currentColor" stroke-width="1.2"/><path d="M1 11h12" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`;
    return `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1" y="1" width="12" height="12" rx="1.5" stroke="currentColor" stroke-width="1.2"/><path d="M1 5h12M5 5v8" stroke="currentColor" stroke-width="1.2"/></svg>`;
  }

  function kindColor(kind: TableKind): string {
    if (kind === "view") return "var(--dv-column)";
    if (kind === "materialized_view") return "var(--dv-index)";
    return "var(--dv-table)";
  }

  function kindLabel(kind: TableKind): string {
    if (kind === "view") return "View";
    if (kind === "materialized_view") return "Mat. View";
    return "Table";
  }

  function fmtRows(n: number | null): string {
    if (n === null || n < 0) return "—";
    if (n >= 1_000_000) return `~${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `~${(n / 1_000).toFixed(0)}k`;
    return String(n);
  }

  function navigateToTable(name: string) {
    goto(`/w/${slug}/connections/${connId}/tables/${name}/schema?schema=${encodeURIComponent(schemaName)}`);
  }

  onMount(() => {
    loadSchemas();
    loadTables();
    loadSchemaEpoch();
    if (typeof window === "undefined") return;

    // Listen for broadcast from parent layout
    window.addEventListener("calyphant:schema_changed", handleSchemaChanged);
  });

  onDestroy(() => {
    if (debounceTimer) clearTimeout(debounceTimer);
    if (typeof window === "undefined") return;

    window.removeEventListener("calyphant:schema_changed", handleSchemaChanged);
  });
</script>

<svelte:head>
  <title>Schema — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="schema-page">
  <!-- Header -->
  <div class="schema-header">
    <div class="schema-header__left">
      <div class="schema-icon">
        <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
          <rect
            x="1"
            y="2"
            width="16"
            height="4"
            rx="1"
            stroke="var(--dv-table)"
            stroke-width="1.3"
          />
          <rect
            x="1"
            y="8.5"
            width="7"
            height="4"
            rx="1"
            stroke="var(--dv-column)"
            stroke-width="1.3"
          />
          <rect
            x="10"
            y="8.5"
            width="7"
            height="4"
            rx="1"
            stroke="var(--dv-relation)"
            stroke-width="1.3"
          />
          <rect
            x="1"
            y="14.5"
            width="4"
            height="2.5"
            rx="0.75"
            stroke="var(--dv-index)"
            stroke-width="1.3"
          />
        </svg>
      </div>
      <div>
        <h1 class="schema-title">Schema</h1>
        <p class="schema-sub">
          {#if !loading}
            {total} object{total === 1 ? "" : "s"} in
            <span class="schema-name-chip">{schemaName}</span>
            {#if schemaEpoch !== null}
              <span class="epoch-chip" title="Current durable schema epoch">epoch {schemaEpoch}</span>
            {/if}
          {:else}
            Loading schema…
          {/if}
        </p>
      </div>
    </div>

    <div class="schema-header__actions">
      <!-- Schema selector -->
      <select
        class="schema-select"
        value={schemaName}
        onchange={(e) => changeSchema((e.currentTarget as HTMLSelectElement).value)}
      >
        {#each availableSchemas as s (s)}
          <option value={s}>{s}</option>
        {/each}
      </select>

      <!-- Refresh -->
      <button
        class="icon-btn {refreshing ? 'icon-btn--spin' : ''}"
        onclick={() => loadTables(true)}
        title="Refresh schema"
        disabled={refreshing}
      >
        <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
          <path
            d="M13 7.5A5.5 5.5 0 1 1 7.5 2M13 2v3.5H9.5"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </button>

      <!-- Capture snapshot -->
      <button
        class="tool-link"
        onclick={captureSnapshot}
        disabled={capturingSnapshot}
        title="Capture a point-in-time schema snapshot for auto-migrate"
      >
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class:icon-btn--spin={capturingSnapshot}>
          <circle cx="7" cy="7" r="5.5" stroke="currentColor" stroke-width="1.2" />
          <path d="M7 4v3l2 1.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        {capturingSnapshot ? "Capturing…" : "Snapshot"}
      </button>

      <!-- Links to schema tools -->
      <a href="/w/{slug}/connections/{connId}/schema/diff" class="tool-link">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path
            d="M2 4h10M2 7h5M2 10h3"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
          />
          <path
            d="M9 9l2 2-2 2"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        Diff
      </a>
      <a href="/w/{slug}/connections/{connId}/schema/history-diff" class="tool-link">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <circle cx="3" cy="7" r="1.2" fill="currentColor" />
          <circle cx="11" cy="7" r="1.2" fill="currentColor" />
          <path
            d="M4.8 7H9.2"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-dasharray="2 1.5"
          />
        </svg>
        History Diff
      </a>
      <a href="/w/{slug}/connections/{connId}/schema/export" class="tool-link">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path
            d="M7 2v7M4 6l3 3 3-3M2 11h10"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        Export
      </a>
      <a href="/w/{slug}/connections/{connId}/schema/enums" class="tool-link">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <path
            d="M2 4h10M2 7h10M2 10h5"
            stroke="currentColor"
            stroke-width="1.2"
            stroke-linecap="round"
          />
        </svg>
        Enums
      </a>
    </div>
  </div>

  <!-- Pending schema changes banner -->
  {#if projectionBanner || pendingChanges.length > 0}
    <div class="pending-banner">
      <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
        <path d="M7.5 2L1.5 13h12L7.5 2z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" />
        <path d="M7.5 6v3.5M7.5 11v.5" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" />
      </svg>
      <div class="pending-banner__body">
        <p class="pending-banner__title">
          {projectionBanner?.message ?? `${pendingChanges.length} pending schema change${pendingChanges.length === 1 ? "" : "s"}`}
        </p>
        {#if pendingChanges.length > 0}
          <p class="pending-banner__list">
            {#each pendingChanges.slice(0, 5) as change (change.migration_id)}
              <span class="pending-chip">
                {change.label ?? change.object_name ?? change.migration_id}
                {#if change.risk_level}<span class="pending-chip__risk">{change.risk_level}</span>{/if}
              </span>
            {/each}
            {#if pendingChanges.length > 5}
              <span class="pending-chip pending-chip--more">+{pendingChanges.length - 5} more</span>
            {/if}
          </p>
        {/if}
      </div>
    </div>
  {/if}

  <!-- Last snapshot result -->
  {#if lastSnapshot}
    <div class="snapshot-banner" class:snapshot-banner--degraded={!lastSnapshot.redis_available}>
      <svg width="15" height="15" viewBox="0 0 15 15" fill="none">
        <circle cx="7.5" cy="7.5" r="5.5" stroke="currentColor" stroke-width="1.2" />
        <path d="M7.5 4.5v3l2 1.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" />
      </svg>
      <p>
        {#if lastSnapshot.redis_available}
          Snapshot captured — {lastSnapshot.table_count} table{lastSnapshot.table_count === 1 ? "" : "s"}.
          <span class="snapshot-id">{lastSnapshot.snapshot_id}</span>
        {:else}
          Snapshot degraded — Redis unavailable, nothing was persisted.
        {/if}
      </p>
    </div>
  {/if}

  <!-- Filter bar -->
  <div class="filter-bar">
    <div class="search-wrap">
      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="search-icon">
        <circle cx="6" cy="6" r="4" stroke="currentColor" stroke-width="1.2" />
        <path d="M10 10l2.5 2.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" />
      </svg>
      <input type="text" bind:value={search} placeholder="Search tables…" class="search-input" />
      {#if search}
        <button class="search-clear" onclick={() => (search = "")} aria-label="Clear search">
          <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
            <path
              d="M2 2l8 8M10 2L2 10"
              stroke="currentColor"
              stroke-width="1.2"
              stroke-linecap="round"
            />
          </svg>
        </button>
      {/if}
    </div>

    <div class="kind-filters">
      {#each [{ value: "all", label: "All", count: total }, { value: "table", label: "Tables", count: counts().table }, { value: "view", label: "Views", count: counts().view }, { value: "materialized_view", label: "Mat. Views", count: counts().materialized_view }] as f (f.value)}
        <button
          class="kind-btn {filterKind === f.value ? 'kind-btn--active' : ''}"
          onclick={() => (filterKind = f.value as typeof filterKind)}
        >
          {f.label}
          <span class="kind-count">{f.count}</span>
        </button>
      {/each}
    </div>
  </div>

  <!-- Table list -->
  {#if loading}
    <div class="table-list">
      {#each { length: 8 } as _, i (i)}
        <div class="table-skeleton">
          <div class="skeleton" style="width: 28px; height: 28px; border-radius: 7px;"></div>
          <div class="table-skeleton__body">
            <div
              class="skeleton"
              style="width: {40 + (i % 4) * 12}%; height: 13px; border-radius: 4px;"
            ></div>
            <div
              class="skeleton"
              style="width: {20 + (i % 3) * 8}%; height: 10px; border-radius: 4px;"
            ></div>
          </div>
          <div class="skeleton" style="width: 48px; height: 20px; border-radius: 999px;"></div>
        </div>
      {/each}
    </div>
  {:else if filtered().length === 0}
    <div class="empty-state">
      <div class="empty-icon">
        <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
          <rect
            x="4"
            y="4"
            width="28"
            height="28"
            rx="4"
            stroke="var(--border-strong)"
            stroke-width="1.5"
          />
          <path d="M4 12h28M12 12v20" stroke="var(--border-strong)" stroke-width="1.5" />
        </svg>
      </div>
      <h2 class="empty-title">
        {search ? `No tables match "${search}"` : `${schemaName} is... empty`}
      </h2>
      <p class="empty-sub">
        {search
          ? "Try a different search term."
          : `Zero tables, zero columns, zero drama. ${schemaName} is a blank page waiting for its first sentence — go write it.`}
      </p>
      {#if search}
        <button class="btn-clear-search" onclick={() => (search = "")}>Clear search</button>
      {/if}
    </div>
  {:else}
    <div class="table-list">
      {#each filtered() as table (table.name)}
        {@const kind = normalizeKind(table.kind)}
        <a
          href="/w/{slug}/connections/{connId}/tables/{table.name}/schema?schema={encodeURIComponent(schemaName)}"
          class="table-row"
          onkeydown={(e) => { if (e.key === 'Enter') { e.preventDefault(); navigateToTable(table.name); } }}
        >
          <div
            class="table-row__icon"
            style="color: {kindColor(kind)}; background: color-mix(in oklab, {kindColor(
              kind
            )} 10%, transparent); border-color: color-mix(in oklab, {kindColor(
              kind
            )} 25%, transparent);"
          >
            <!-- eslint-disable-next-line svelte/no-at-html-tags -->
            {@html kindIcon(kind)}
          </div>

          <div class="table-row__info">
            <div class="table-row__name-row">
              <span class="table-name">{table.name}</span>
            </div>
            <div class="table-row__meta">
              <span class="table-schema">{schemaName}.{table.name}</span>
            </div>
          </div>

          <div class="table-row__right">
            <span
              class="kind-chip"
              style="color: {kindColor(kind)}; background: color-mix(in oklab, {kindColor(
                kind
              )} 10%, transparent); border-color: color-mix(in oklab, {kindColor(
                kind
              )} 25%, transparent);"
            >
              {kindLabel(kind)}
            </span>
            {#if kind !== "view"}
              <span class="row-est">
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none">
                  <path
                    d="M1 5.5h9M5.5 1v9"
                    stroke="currentColor"
                    stroke-width="1.1"
                    stroke-linecap="round"
                  />
                </svg>
                {fmtRows(table.row_estimate)} rows
              </span>
            {/if}
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none" class="table-row__arrow">
              <path
                d="M4 7h6M7 4l3 3-3 3"
                stroke="currentColor"
                stroke-width="1.3"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </div>
        </a>
      {/each}
    </div>

    {#if filtered().length > 0}
      <p class="list-footer">
        Showing {filtered().length} of {total} objects · Click any row to inspect columns, indexes, and
        constraints
      </p>
    {/if}
  {/if}
</div>
