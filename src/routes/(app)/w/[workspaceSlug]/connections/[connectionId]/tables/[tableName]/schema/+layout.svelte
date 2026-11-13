<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { setContext, untrack } from "svelte";
  import type { Snippet } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import AiExplainPanel from "#lib/components/ai/AiExplainPanel.svelte";
  import { schemaEpoch } from "#lib/stores/schema-epoch.svelte.ts";
  import type { SchemaTableSummary } from "#lib/api/index.ts";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "./context";

  let { children }: { children: Snippet } = $props();

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived(page.data?.connection);
  const slug = $derived((page.data?.workspaceSlug as string) ?? "");
  const connId = $derived((page.data?.connectionId as string) ?? "");
  const tableName = $derived((page.params.tableName as string) ?? "");
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const schemaName = $derived((page.url.searchParams.get("schema") as string) ?? "public");

  let details = $state<SchemaTableContext["details"]>(null);
  let loading = $state(false);
  let tableSummary = $state<SchemaTableSummary | null>(null);

  async function refresh() {
    if (!connId || !tableName) return;
    loading = true;
    try {
      const res = await api.engine.schema.table(connId, tableName, { schema_name: schemaName });
      if (res.ok) {
        details = res.data;
      } else {
        toast.error("Failed to load schema", res.error.error);
      }
    } finally {
      loading = false;
    }
  }

  async function loadTableSummary() {
    if (!connId || !tableName) return;
    const res = await api.engine.schema.tables(connId, { schema_name: schemaName });
    if (res.ok) tableSummary = res.data.tables.find((t) => t.name === tableName) ?? null;
  }

  $effect(() => {
    if (connId && tableName) {
      refresh();
      loadTableSummary();
    }
  });

  // A migration applying/rolling back changes this table's structure — refetch when it changes.
  // invalidate("app:connection") alone doesn't reach here: this layout has no +page.ts/depends()
  // of its own, so it never re-subscribes to page.data once mounted.
  let lastSchemaDirty = untrack(() => schemaEpoch.dirtyFor(connId));
  $effect(() => {
    const dirty = schemaEpoch.dirtyFor(connId);
    if (dirty === lastSchemaDirty) return;
    lastSchemaDirty = dirty;
    refresh();
    loadTableSummary();
  });

  setContext<SchemaTableContext>(SCHEMA_TABLE_CONTEXT_KEY, {
    get details() {
      return details;
    },
    get loading() {
      return loading;
    },
    get connId() {
      return connId;
    },
    get tableName() {
      return tableName;
    },
    get slug() {
      return slug;
    },
    get isReadOnly() {
      return isReadOnly;
    },
    get schemaName() {
      return schemaName;
    },
    refresh,
  });

  const base = $derived(`/w/${slug}/connections/${connId}/tables/${tableName}/schema`);
  const currentPath = $derived(page.url.pathname);
  const schemaSuffix = $derived(`?schema=${encodeURIComponent(schemaName)}`);

  // pending_count is the reliable signal — the banner object itself can be present with nothing
  // actually pending (pending_count: 0), so its mere presence isn't enough to show the banner.
  // A null banner means there is no reliable pending signal, which must read as "not pending"
  // (not as pending) to avoid a false-positive banner.
  const hasPendingChanges = $derived(
    details?.projection_banner ? (details.projection_banner.pending_count ?? 0) > 0 : false
  );

  let explainOpen = $state(false);

  const navItems = [
    {
      segment: "overview",
      label: "Overview",
      description: "Summary, table state, and key health signals",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1.5" y="1.5" width="11" height="11" rx="1.2" stroke="currentColor" stroke-width="1.1"/><path d="M1.5 5.5h11" stroke="currentColor" stroke-width="1.1"/></svg>`,
    },
    {
      segment: "columns",
      label: "Columns",
      description: "Column definitions, defaults, nullability, and comments",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1.5" y="1.5" width="11" height="11" rx="1.2" stroke="currentColor" stroke-width="1.1"/><path d="M5.5 1.5v11M9 1.5v11" stroke="currentColor" stroke-width="1.1"/></svg>`,
    },
    {
      segment: "relationships",
      label: "Relationships",
      description: "Foreign keys and table connections",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="3.5" cy="3.5" r="2" stroke="currentColor" stroke-width="1.1"/><circle cx="10.5" cy="10.5" r="2" stroke="currentColor" stroke-width="1.1"/><path d="M5 5l4 4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`,
    },
    {
      segment: "constraints",
      label: "Constraints",
      description: "Primary, unique, check, and correctness rules",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7a5 5 0 0 1 10 0" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/><path d="M2 7h10" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`,
    },
    {
      segment: "indexes",
      label: "Indexes",
      description: "Performance indexes and access paths",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 2h10M2 5h10M2 8h6M2 11h4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`,
    },
    {
      segment: "policies",
      label: "Policies",
      description: "Row-level security and access policies",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="2" y="6" width="10" height="6.5" rx="1" stroke="currentColor" stroke-width="1.1"/><path d="M4 6V4a3 3 0 0 1 6 0v2" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`,
    },
    {
      segment: "permissions",
      label: "Permissions",
      description: "Role, grant, and capability context",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M7 1.5L12.5 3.7v3.1c0 3.3-2.3 5.9-5.5 6.7-3.2-.8-5.5-3.4-5.5-6.7V3.7L7 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/></svg>`,
    },
    {
      segment: "activity",
      label: "Activity",
      description: "Schema history, migrations, and lifecycle events",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><path d="M2 7.5h11M9 3.5l4 4-4 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
    },
    {
      segment: "settings",
      label: "Settings",
      description: "Table-level settings and danger-zone actions",
      icon: `<svg width="14" height="14" viewBox="0 0 14 14" fill="none"><circle cx="7" cy="7" r="2" stroke="currentColor" stroke-width="1.1"/><path d="M7 1.5v2M7 10.5v2M1.5 7h2M10.5 7h2M3.1 3.1l1.4 1.4M9.5 9.5l1.4 1.4M3.1 10.9l1.4-1.4M9.5 4.5l1.4-1.4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/></svg>`,
    },
  ];

  function isActive(segment: string): boolean {
    return currentPath === `${base}/${segment}` || currentPath.startsWith(`${base}/${segment}/`);
  }
</script>

{#if details?.projection_banner && hasPendingChanges}
  <div class="schema-pending-banner">
    <strong>Pending changes.</strong>
    {details.projection_banner.message}
    {#if typeof details.projection_banner.pending_count === "number"}
      <span class="schema-pending-banner__count">
        ({details.projection_banner.pending_count} pending)
      </span>
    {/if}
  </div>
{/if}

<div class="schema-body">
  <div class="schema-tabs">
    <div class="schema-tabs__list" role="tablist" aria-label="Schema sections" aria-orientation="vertical">
      {#each navItems as item (item.segment)}
        {@const active = isActive(item.segment)}
        <a
          href="{base}/{item.segment}{schemaSuffix}"
          class="schema-tabs__trigger"
          class:active
          role="tab"
          aria-selected={active}
          title={item.description}
          aria-label={`${item.label}: ${item.description}`}
        >
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html item.icon}
          <span>{item.label}</span>
        </a>
      {/each}
    </div>
    <button
      type="button"
      class="schema-nav__ai"
      onclick={() => (explainOpen = true)}
      disabled={loading || !details}
      title="Explain this table with AI"
    >
      Explain with AI
    </button>
  </div>

  <div class="schema-content">
    {@render children()}
  </div>
</div>

<AiExplainPanel
  open={explainOpen}
  onclose={() => (explainOpen = false)}
  {tableName}
  connectionId={connId}
  workspaceSlug={slug}
  tableDetails={details}
  {tableSummary}
/>

<style>
  .schema-pending-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0.625rem 1.75rem;
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-bottom: 1px solid var(--warning-border);
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.4;
  }

  .schema-pending-banner strong {
    color: var(--text-primary);
  }

  .schema-pending-banner__count {
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .schema-body {
    display: flex;
    align-items: flex-start;
    min-height: 0;
  }

  .schema-tabs {
    flex: 0 0 auto;
    display: flex;
    flex-direction: column;
    width: 15rem;
    background: var(--surface);
    border-right: 1px solid var(--border);
    align-self: stretch;
  }

  .schema-tabs__list {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    padding: 0.75rem;
    overflow-y: auto;
  }

  .schema-tabs__trigger {
    display: flex;
    width: 100%;
    box-sizing: border-box;
    align-items: center;
    gap: 8px;
    padding: 0.5rem 0.625rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    border-left: 2px solid transparent;
    border-radius: var(--radius-md);
    transition: color 0.15s, background-color 0.15s, border-color 0.15s;
    white-space: nowrap;
  }

  .schema-tabs__trigger:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }

  .schema-tabs__trigger.active {
    color: var(--brand);
    background: var(--brand-subtle);
    border-left-color: var(--brand);
    font-weight: 600;
  }

  .schema-nav__ai {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    margin: 0 0.75rem 0.75rem;
    padding: 0.5rem 0.625rem;
    font-family: var(--font-sans);
    font-size: 0.8125rem;
    font-weight: 500;
    border-radius: var(--radius-md);
    border: 1px solid var(--pulse-border);
    background: var(--pulse-subtle);
    color: var(--pulse);
    cursor: pointer;
    white-space: nowrap;
    transition: all 0.12s;
  }

  .schema-nav__ai:hover:not(:disabled) {
    background: color-mix(in oklab, var(--pulse) 12%, transparent);
    border-color: var(--pulse);
  }

  .schema-nav__ai:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .schema-content {
    flex: 1 1 auto;
    min-width: 0;
  }

  @media (max-width: 768px) {
    .schema-body {
      flex-direction: column;
    }

    .schema-tabs {
      width: 100%;
      border-right: none;
      border-bottom: 1px solid var(--border);
    }

    .schema-tabs__list {
      flex-direction: row;
      overflow-x: auto;
    }
  }
</style>
