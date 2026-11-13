<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { onMount } from "svelte";
  import type { Snippet } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";

  let { children }: { children: Snippet } = $props();

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived(page.data?.connection);
  const slug = $derived((page.data?.workspaceSlug as string) ?? "");
  const connId = $derived((page.data?.connectionId as string) ?? "");
  const tableName = $derived((page.params.tableName as string) ?? "");
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  const base = $derived(`/w/${slug}/connections/${connId}/tables/${tableName}`);
  const currentPath = $derived(page.url.pathname);
  const onSchemaSection = $derived(currentPath === base + "/schema" || currentPath.startsWith(base + "/schema/"));
  const schemaQuery = $derived(page.url.searchParams.get("schema") ?? "public");
  const schemaSuffix = $derived(`?schema=${encodeURIComponent(schemaQuery)}`);

  const pageTitle = $derived(`${tableName} — ${conn?.name ?? "Connection"}`);

  let availableSchemas = $state<string[]>([]);
  let switchingSchema = $state(false);

  async function loadSchemas() {
    try {
      const res = await api.engine.schema.schemas(connId);
      if (res.ok && res.data.schemas.length) availableSchemas = res.data.schemas;
    } catch { /* dropdown just falls back to the current schema */ }
  }

  async function changeSchema(nextSchema: string) {
    if (nextSchema === schemaQuery || switchingSchema) return;
    switchingSchema = true;
    try {
      const res = await api.engine.tables.listTables(connId, { schema_name: nextSchema });
      const tableStillExists = res.ok && (res.data.tables ?? []).some((t) => t.table_name === tableName);
      if (tableStillExists) {
        await goto(`${base}${onSchemaSection ? "/schema" : ""}?schema=${encodeURIComponent(nextSchema)}`);
      } else {
        await goto(`/w/${slug}/connections/${connId}/tables?schema=${encodeURIComponent(nextSchema)}`);
      }
    } finally {
      switchingSchema = false;
    }
  }

  onMount(loadSchemas);
</script>

<svelte:head>
  <title>{pageTitle}</title>
</svelte:head>

<div class="table-shell">
  <div class="tab-bar">
    <div class="tab-bar__identity">
      <div class="tab-bar__icon">
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <rect x="0.5" y="0.5" width="12" height="12" rx="1.5" stroke="var(--dv-table)" stroke-width="1"/>
          <path d="M0.5 4.5h12M4.5 4.5v8" stroke="var(--dv-table)" stroke-width="1"/>
        </svg>
      </div>
      <span class="tab-bar__name">{tableName}</span>
      <select
        class="schema-select"
        value={schemaQuery}
        disabled={switchingSchema}
        title="Switch schema"
        onchange={(e) => changeSchema((e.currentTarget as HTMLSelectElement).value)}
      >
        {#if !availableSchemas.includes(schemaQuery)}
          <option value={schemaQuery}>{schemaQuery}</option>
        {/if}
        {#each availableSchemas as s (s)}
          <option value={s}>{s}</option>
        {/each}
      </select>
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
      <a href="{base}{schemaSuffix}" class="tab-btn" class:tab-btn--active={!onSchemaSection}>
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <rect x="0.5" y="0.5" width="12" height="12" rx="1.5" stroke="currentColor" stroke-width="1"/>
          <path d="M0.5 4.5h12M4.5 4.5v8" stroke="currentColor" stroke-width="1"/>
        </svg>
        Data
      </a>
      <a href="{base}/schema{schemaSuffix}" class="tab-btn" class:tab-btn--active={onSchemaSection}>
        <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
          <rect x="0.5" y="0.5" width="12" height="4" rx="1" stroke="currentColor" stroke-width="1"/>
          <rect x="0.5" y="7" width="5.5" height="4" rx="1" stroke="currentColor" stroke-width="1"/>
          <rect x="7" y="7" width="5.5" height="4" rx="1" stroke="currentColor" stroke-width="1"/>
        </svg>
        Schema
      </a>
    </nav>
  </div>

  <div class="tab-content">
    {@render children()}
  </div>
</div>

<style>
  .table-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--bg);
  }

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

  .schema-select {
    font-family: var(--font-mono);
    font-size: 0.6875rem;
    padding: 1px 4px 1px 6px;
    border-radius: 4px;
    background: var(--brand-subtle);
    color: var(--brand);
    border: 1px solid var(--brand-border);
    flex-shrink: 0;
    cursor: pointer;
    outline: none;
  }
  .schema-select:disabled {
    opacity: 0.6;
    cursor: wait;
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
    text-decoration: none;
    transition: color 0.15s, border-color 0.15s;
    position: relative;
  }

  .tab-btn:hover { color: var(--text-primary); }

  .tab-btn--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  .tab-content {
    flex: 1;
    min-height: 0;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
</style>
