<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/tables/[tableName]/schema/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/stores";
  import { setContext } from "svelte";
  import type { Snippet } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { toast } from "$lib/stores/toast.svelte";
  import AiExplainPanel from "$lib/components/ai/AiExplainPanel.svelte";
  import type { SchemaTableSummary } from "$lib/api";
  import { SCHEMA_TABLE_CONTEXT_KEY, type SchemaTableContext } from "./context";

  let { children }: { children: Snippet } = $props();

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection);
  const slug = $derived(($page.data?.workspaceSlug as string) ?? "");
  const connId = $derived(($page.data?.connectionId as string) ?? "");
  const tableName = $derived(($page.params.tableName as string) ?? "");
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  let details = $state<SchemaTableContext["details"]>(null);
  let loading = $state(false);
  let tableSummary = $state<SchemaTableSummary | null>(null);

  async function refresh() {
    if (!connId || !tableName) return;
    loading = true;
    try {
      const res = await api.engine.schema.table(connId, tableName);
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
    const res = await api.engine.schema.tables(connId, {});
    if (res.ok) tableSummary = res.data.tables.find((t) => t.name === tableName) ?? null;
  }

  $effect(() => {
    if (connId && tableName) {
      refresh();
      loadTableSummary();
    }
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
    refresh,
  });

  const base = $derived(`/w/${slug}/connections/${connId}/tables/${tableName}/schema`);
  const currentPath = $derived($page.url.pathname);

  // pending_count is the reliable signal — the banner object itself can be present with nothing
  // actually pending (pending_count: 0), so its mere presence isn't enough to show the banner.
  const hasPendingChanges = $derived(
    (details?.projection_banner?.pending_count ?? 1) > 0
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

<nav class="schema-nav" aria-label="Schema sections">
  <div class="schema-nav__inner" role="tablist">
    {#each navItems as item (item.segment)}
      {@const active = isActive(item.segment)}
      <a
        href="{base}/{item.segment}"
        class="schema-nav__item"
        class:schema-nav__item--active={active}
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
</nav>

{@render children()}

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

  .schema-nav {
    display: flex;
    align-items: center;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
    scrollbar-width: none;
  }

  .schema-nav__ai {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin: 0 1.25rem 0 auto;
    padding: 0.3125rem 0.75rem;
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
  .schema-nav::-webkit-scrollbar {
    display: none;
  }

  .schema-nav__inner {
    display: flex;
    align-items: center;
    gap: 0;
    padding: 0 1.25rem;
    min-width: max-content;
  }

  .schema-nav__item {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 0.625rem 0.875rem;
    font-size: 0.8125rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    border-bottom: 2px solid transparent;
    transition: color 0.15s, border-color 0.15s;
    white-space: nowrap;
  }
  .schema-nav__item:hover {
    color: var(--text-primary);
  }
  .schema-nav__item--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  @media (max-width: 640px) {
    .schema-nav__inner {
      padding: 0 1rem;
    }
  }
</style>
