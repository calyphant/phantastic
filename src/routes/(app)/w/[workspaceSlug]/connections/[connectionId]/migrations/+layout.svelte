<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy, onMount } from "svelte";
  import type { Snippet } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type { ConnectionResponse, MigrationApplyStatusResponse } from "#lib/api/types.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { createMigrationApplyStatusPoller } from "#lib/stores/migrations/apply-status-poller.svelte.ts";
  import { createMigrationEventRefreshDispatcher } from "#lib/stores/migrations/event-refresh-dispatcher.svelte.ts";
  import { setMigrationApplyStatusContext } from "#lib/stores/migrations/apply-status-context.ts";

  let { children }: { children: Snippet } = $props();

  const api = createCalyphantApi({ getAccessToken: () => readAccessToken() });

  const conn = $derived(page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived(page.data?.connectionId as string);
  const slug = $derived(page.data?.workspaceSlug as string);
  const base = $derived(`/w/${slug}/connections/${connId}/migrations`);
  const governanceHref = $derived(`/w/${slug}/settings/migrations?tab=governance`);
  const promotionHref = $derived(`/w/${slug}/settings/migrations/promotion`);

  const currentPath = $derived(page.url.pathname);

  // The parent connection layout already renders read-only and baseline-required
  // banners and blocks children on baseline_required. This sub-layout adds the
  // migrations-specific apply-lock banner and the sub-nav that every migrations
  // child route should inherit (§ 4.5 "Connection layout" integration).
  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);

  // Apply-status polling drives the inline lock banner. Poller respects
  // connection scope + hidden-tab throttling on its own.
  let applyStatus = $state<MigrationApplyStatusResponse | null>(null);

  // svelte-ignore state_referenced_locally
  const initialConnId = connId;
  const poller = createMigrationApplyStatusPoller({
    connectionId: initialConnId,
    fetch: async (id, signal) => {
      const result = await api.engine.migrations.applyStatus(id);
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      if (!result.ok) throw new Error(result.error.error);
      return result.data;
    },
    onUpdate: (status) => {
      applyStatus = status;
    },
  });
  // Started in onMount, not at init: start() fires an immediate fetch and
  // component init also runs on the server during SSR, where there is no
  // access token (cookies live on document) — fetching there only produces
  // a spurious 401 plus SvelteKit's eager-fetch warning.
  onMount(() => {
    poller.start();
  });

  // Per src/docs/api/migrations.md, /apply-status is polled only during active
  // operations. Idle transitions in — someone else starting an apply — reach us
  // via workspace events; the dispatcher fires an apply_status refresh on
  // migration_applied / migration_apply_failed and we re-hit the endpoint once.
  //
  // One poller + one dispatcher per migrations sub-tree — exposed through
  // context so child routes (timeline page today, others later) reuse the same
  // signal instead of standing up parallel workers.
  const dispatcher = createMigrationEventRefreshDispatcher();
  const unregisterApplyStatus = dispatcher.register({
    target: "apply_status",
    connectionId: initialConnId,
    handler: () => poller.refresh(),
  });

  setMigrationApplyStatusContext({
    get status() {
      return applyStatus;
    },
    refresh: () => poller.refresh(),
    dispatcher,
  });

  onDestroy(() => {
    unregisterApplyStatus();
    dispatcher.dispose();
    poller.dispose();
  });

  // Sub-nav entries — matches the migration surfaces from § 4.1. Governance
  // settings lives in workspace settings (`/settings/migrations`) but reads
  // well next to migrations content, so it's linked here.
  interface SubNavItem {
    href: string;
    label: string;
    match: (path: string) => boolean;
    external?: boolean;
  }
  const subNav: SubNavItem[] = $derived([
    {
      href: base,
      label: "Timeline",
      match: (p) =>
        p === base ||
        (p.startsWith(`${base}/`) &&
          !p.startsWith(`${base}/series`) &&
          !p.startsWith(`${base}/approvals`) &&
          !p.startsWith(`${base}/notifications`) &&
          !p.startsWith(`${base}/audit`) &&
          !p.startsWith(`${base}/diagnostics`)),
    },
    {
      href: `${base}/series`,
      label: "Series",
      match: (p) => p.startsWith(`${base}/series`),
    },
    {
      href: `${base}/approvals`,
      label: "Approvals",
      match: (p) => p.startsWith(`${base}/approvals`),
    },
    {
      href: `${base}/notifications`,
      label: "Notifications",
      match: (p) => p.startsWith(`${base}/notifications`),
    },
    {
      href: `${base}/audit`,
      label: "Audit",
      match: (p) => p.startsWith(`${base}/audit`),
    },
    {
      href: `${base}/diagnostics`,
      label: "Diagnostics",
      match: (p) => p.startsWith(`${base}/diagnostics`),
    },
    {
      href: governanceHref,
      label: "Governance",
      match: (p) => p === governanceHref,
      external: true,
    },
    {
      href: promotionHref,
      label: "Promotion",
      match: (p) => p.startsWith(promotionHref),
      external: true,
    },
  ]);

  function shortId(id: string | null): string {
    return id ? `${id.slice(0, 8)}…` : "";
  }
</script>

<div class="mig-shell">
  <nav class="mig-subnav" aria-label="Migrations sub-navigation">
    <div class="mig-subnav__inner">
      {#each subNav as item (item.href)}
        {@const active = item.match(currentPath)}
        <a
          href={item.href}
          class="mig-subnav__link"
          class:mig-subnav__link--active={active}
          aria-current={active ? "page" : undefined}
        >
          <span>{item.label}</span>
          {#if item.external}
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path
                d="M3.5 2h4.5v4.5M8 2L3.5 6.5M2 4v4h4"
                stroke="currentColor"
                stroke-width="1.1"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          {/if}
        </a>
      {/each}
    </div>
  </nav>

  {#if isReadOnly}
    <!-- Complements the parent layout's read-only top banner with an inline
         reminder scoped to migration surfaces, where the effect (all mutations
         disabled) is what the user cares about here. -->
    <div class="mig-banner mig-banner--muted" role="status">
      <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true">
        <rect
          x="1.5"
          y="6"
          width="11"
          height="6.5"
          rx="1"
          stroke="currentColor"
          stroke-width="1.1"
        />
        <path
          d="M3.5 6V4.5a3.5 3.5 0 0 1 7 0V6"
          stroke="currentColor"
          stroke-width="1.1"
          stroke-linecap="round"
        />
      </svg>
      <span>
        Connection is read-only. Apply, rollback, resolve, and save-as-migration are disabled.
      </span>
    </div>
  {/if}

  {#if applyStatus?.applying}
    <div class="mig-banner mig-banner--warn" role="status" aria-live="polite">
      <span class="mig-banner__dot" aria-hidden="true"></span>
      <span>
        <strong>Apply in progress.</strong>
        {#if applyStatus.migration_version || applyStatus.migration_id}
          Migration
          {#if applyStatus.migration_id}
            <a class="mig-banner__link" href={`${base}/${applyStatus.migration_id}`}
              >{applyStatus.migration_version ?? shortId(applyStatus.migration_id)}</a
            >
          {:else}
            <code>{applyStatus.migration_version}</code>
          {/if}
        {/if}
        is running — apply, rollback, and rebase are blocked until it finishes.
      </span>
    </div>
  {/if}

  <div class="mig-content">
    {@render children()}
  </div>
</div>

<style>
  .mig-shell {
    display: flex;
    flex-direction: column;
    min-height: 100%;
  }
  .mig-subnav {
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    overflow-x: auto;
    scrollbar-width: none;
    position: sticky;
    top: 0;
    z-index: 5;
  }
  .mig-subnav::-webkit-scrollbar {
    display: none;
  }
  .mig-subnav__inner {
    display: flex;
    align-items: center;
    gap: 2px;
    padding: 0.25rem 1.5rem;
    max-width: 1200px;
    margin: 0 auto;
    min-width: max-content;
  }
  .mig-subnav__link {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    padding: 0.4375rem 0.75rem;
    font-size: 0.75rem;
    font-weight: 500;
    color: var(--text-muted);
    text-decoration: none;
    border-radius: 6px;
    white-space: nowrap;
    transition:
      color 0.15s,
      background 0.15s;
  }
  .mig-subnav__link:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
  }
  .mig-subnav__link--active {
    color: var(--brand, var(--text-primary));
    background: color-mix(in oklab, var(--brand, currentColor) 8%, transparent);
    font-weight: 600;
  }
  .mig-banner {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 1.5rem;
    font-size: 0.8125rem;
    border-bottom: 1px solid var(--border);
  }
  .mig-banner--muted {
    background: var(--surface-subtle);
    color: var(--text-secondary);
  }
  .mig-banner--warn {
    background: color-mix(in oklab, var(--warning) 10%, var(--surface));
    color: var(--warning);
    border-bottom-color: color-mix(in oklab, var(--warning) 30%, transparent);
  }
  .mig-banner strong {
    color: var(--text-primary);
  }
  .mig-banner__dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
    animation: mig-pulse 1.5s ease-in-out infinite;
  }
  @keyframes mig-pulse {
    0%,
    100% {
      opacity: 1;
    }
    50% {
      opacity: 0.35;
    }
  }
  .mig-banner__link {
    color: inherit;
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
    text-decoration: underline;
  }
  .mig-banner code {
    font-family: var(--font-mono, ui-monospace, monospace);
    font-size: 0.75rem;
  }
  .mig-content {
    flex: 1;
    min-height: 0;
  }
</style>
