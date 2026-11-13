<!-- src/routes/(app)/w/[workspaceSlug]/connections/[connectionId]/+layout.svelte -->
<script lang="ts">
  import { page } from "$app/state";
  import { browser } from "$app/env";
  import { onMount, onDestroy, setContext } from "svelte";
  import type { Snippet } from "svelte";
  import NetworkGuard from "#lib/components/ui/NetworkGuard.svelte";
  import RestoredBanner from "#lib/components/ui/RestoredBanner.svelte";
  import { invalidate } from "$app/navigation";
  import { createCalyphantApi, type ApiResult } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { toast } from "#lib/stores/toast.svelte.ts";
  import { connectionStatusColor, connectionStatusLabel } from "./shared";
  import type { LayoutData } from "./$types";
  import type { TeamsWorkspaceSecurityPolicyResponse } from "#lib/api/types.ts";
  import { WORKSPACE_SECURITY_POLICY_CONTEXT_KEY } from "./shared";

  let { children, data }: { children: Snippet; data: LayoutData } = $props();

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived(data.connection);
  const slug = $derived(data.workspaceSlug);
  const connId = $derived(data.connectionId);

  const isReadOnly = $derived(
    conn?.capabilities?.privileges?.is_read_only === true
  );
  const privilegeWarnings = $derived(
    conn?.capabilities?.privileges?.privilege_warnings ?? []
  );
  const baselineRequired = $derived(conn?.lifecycle_state === "baseline_required");

  const currentPath = $derived(page.url.pathname);

  // Workspace security policy — best-effort (owner-only route; 403 for everyone else is
  // expected and silently ignored). Shared via context for the overview page's trust display.
  let workspaceSecurityPolicy = $state<TeamsWorkspaceSecurityPolicyResponse | null>(null);
  setContext(WORKSPACE_SECURITY_POLICY_CONTEXT_KEY, {
    get current() {
      return workspaceSecurityPolicy;
    },
  });

  $effect(() => {
    // Client-only: reads cookies via fetch and touches no SSR-safe state.
    if (!browser) return;
    const workspaceId = conn?.workspace_id;
    workspaceSecurityPolicy = null;
    if (!workspaceId) return;
    api.iam.teams.getWorkspaceSecurityPolicy(workspaceId).then((result) => {
      if (result.ok) workspaceSecurityPolicy = result.data;
    });
  });

  // True when this connection's trust story depends on a pinned CA (workspace policy requires
  // one, or this connection already carries one) — see onVisibilityChange below.
  const pinnedCaTrustStory = $derived(
    (workspaceSecurityPolicy?.require_ca_bundle_pinned ?? false) || conn?.ca_bundle_fingerprint != null
  );

  type NetworkGuardRef = {
    reportServerError: () => void;
  };

  let guardRef = $state<NetworkGuardRef | null>(null);
  let showRestored = $state(false);

  function isActive(segment: string): boolean {
    const base = `/w/${slug}/connections/${connId}`;
    if (segment === "") return currentPath === base;
    return currentPath.startsWith(`${base}/${segment}`);
  }

  // Keep-alive heartbeat — every 4 minutes while page is visible
  let heartbeatInterval: ReturnType<typeof setInterval> | null = null;
  let lastHeartbeat = 0;

  async function guardedApiCall<T>(fn: () => Promise<ApiResult<T>>): Promise<ApiResult<T> | null> {
    try {
      const result = await fn();
      if (
        !result.ok &&
        (result.meta.status === 503 ||
          result.meta.status === 0 ||
          result.error.code === "TRANSPORT_ERROR")
      ) {
        stopHeartbeat();
        guardRef?.reportServerError();
      }
      return result;
    } catch {
      stopHeartbeat();
      guardRef?.reportServerError();
      return null;
    }
  }

  function startHeartbeat() {
    if (!browser) return;
    if (heartbeatInterval) return;
    heartbeatInterval = setInterval(async () => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastHeartbeat < 230_000) return; // 3m50s guard
      lastHeartbeat = now;
      await guardedApiCall(() => api.engine.connections.heartbeat(connId));
    }, 60_000); // check every minute, send every ~4min
  }

  // Heartbeat doesn't thread either CA bundle (fire-and-forget pulse), so it can silently
  // fail to keep a pinned-CA workspace's database awake even though /ping still succeeds.
  // Nudge with a real /ping — which does thread both bundles — whenever the tab regains
  // visibility, since that's exactly when a heartbeat-starved database would have gone to
  // sleep. Falls back silently if /ping is forbidden (share-link guests can heartbeat but
  // not ping).
  function onVisibilityChange() {
    if (typeof document === "undefined") return;
    if (document.visibilityState !== "visible" || !pinnedCaTrustStory) return;
    guardedApiCall(() => api.engine.connections.ping(connId));
  }

  function stopHeartbeat() {
    if (heartbeatInterval) {
      clearInterval(heartbeatInterval);
      heartbeatInterval = null;
    }
  }

  async function handleRetry() {
    const result = await guardedApiCall(() => api.engine.connections.get(connId));
    if (!result) {
      throw new Error("Connection check failed");
    }

    if (!result.ok) {
      throw new Error("Connection still unavailable");
    }

    lastHeartbeat = 0;
    startHeartbeat();
    showRestored = true;
  }

  // Baseline polling — while lifecycle_state is baseline_required, poll every 3s
  // for up to 60s (introspection itself times out server-side at 20s).
  let baselinePollInterval: ReturnType<typeof setInterval> | null = null;
  let baselinePollElapsedMs = 0;
  let baselinePollTimedOut = $state(false);

  function startBaselinePolling() {
    if (baselinePollInterval || !baselineRequired) return;
    baselinePollTimedOut = false;
    baselinePollElapsedMs = 0;
    baselinePollInterval = setInterval(async () => {
      if (typeof document === "undefined" || document.visibilityState !== "visible") return;
      baselinePollElapsedMs += 3_000;
      if (baselinePollElapsedMs >= 60_000) {
        stopBaselinePolling();
        baselinePollTimedOut = true;
        return;
      }
      const result = await guardedApiCall(() => api.engine.connections.get(connId));
      if (result?.ok && result.data.lifecycle_state !== "baseline_required") {
        stopBaselinePolling();
        await invalidate("app:connection");
      }
    }, 3_000);
  }

  function stopBaselinePolling() {
    if (baselinePollInterval) {
      clearInterval(baselinePollInterval);
      baselinePollInterval = null;
    }
  }

  $effect(() => {
    // Client-only: arms timers that read document.visibilityState.
    if (!browser) return;
    if (baselineRequired) startBaselinePolling();
    else stopBaselinePolling();
  });

  onMount(() => {
    startHeartbeat();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  });

  // Watch for status changes to notify user
  let lastToastStatus = $state<string | null>(null);
  $effect(() => {
    const currentStatus = conn?.status;
    if (currentStatus === "unreachable" && currentStatus !== lastToastStatus) {
      toast.error(
        `Connection ${currentStatus}`,
        `Database "${conn.name}" is currently ${currentStatus}. Check your credentials or network.`
      );
      lastToastStatus = currentStatus;
    } else if (currentStatus === "active") {
      lastToastStatus = null;
    }
  });

  onDestroy(() => {
    stopHeartbeat();
    stopBaselinePolling();
    // onDestroy also runs on the server after SSR render, where `document`
    // does not exist — guard so a hard refresh can't 500 here.
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", onVisibilityChange);
    }
  });

  // Nav items — write-restricted ones are dimmed when read-only
  const navItems = [
    {
      segment: "",
      label: "Overview",
      icon: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none"><rect x="1" y="1" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="8.5" y="1" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="1" y="8.5" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="8.5" y="8.5" width="5.5" height="5.5" rx="1" stroke="currentColor" stroke-width="1.2"/></svg>`,
      writeOnly: false,
    },
    {
      segment: "schema",
      label: "Schema",
      icon: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none"><rect x="1" y="2" width="13" height="3.5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="1" y="7" width="6" height="3.5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="9" y="7" width="5" height="3.5" rx="1" stroke="currentColor" stroke-width="1.2"/><rect x="1" y="12" width="4" height="2" rx="1" stroke="currentColor" stroke-width="1.2"/></svg>`,
      writeOnly: false,
    },
    {
      segment: "queries",
      label: "Queries",
      icon: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none"><path d="M2 3.5h11M2 7.5h7M2 11.5h5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/><path d="M10 10l2.5 2.5M12 8.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
      writeOnly: false,
    },
    {
      segment: "tables",
      label: "Tables",
      icon: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none"><rect x="1" y="1" width="13" height="13" rx="1.5" stroke="currentColor" stroke-width="1.2"/><path d="M1 5h13M5 5v9" stroke="currentColor" stroke-width="1.2"/></svg>`,
      writeOnly: false,
    },
    {
      segment: "migrations",
      label: "Migrations",
      icon: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none"><path d="M2 7.5h11M9 3.5l4 4-4 4" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      writeOnly: true,
      baselineGated: true,
    },
    {
      segment: "backups",
      label: "Backups",
      icon: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none"><path d="M7.5 2v7M4.5 6l3 3 3-3M2 12h11" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
      writeOnly: true,
    },
    {
      segment: "extensions",
      label: "Extensions",
      icon: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none"><path d="M7.5 1.5L13 4.5v6L7.5 13.5 2 10.5v-6L7.5 1.5z" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/><circle cx="7.5" cy="7.5" r="2" stroke="currentColor" stroke-width="1.2"/></svg>`,
      writeOnly: false,
    },
    {
      segment: "monitoring",
      label: "Monitoring",
      icon: `<svg width="15" height="15" viewBox="0 0 15 15" fill="none"><path d="M1 10l3-4 3 2 3-5 3 3" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M1 13h13" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/></svg>`,
      writeOnly: false,
    },
  ];

  // Mobile nav toggle
  let mobileNavOpen = $state(false);
</script>

<svelte:head>
  <title>{conn?.name ?? "Connection"} — Calyphant</title>
</svelte:head>

<RestoredBanner bind:visible={showRestored} />

<NetworkGuard bind:this={guardRef} onRetry={handleRetry} retryLabel="Resume working">
<div class="conn-shell">
  <!-- ── Read-only banner ── -->
  {#if isReadOnly}
    <div class="ro-banner">
      <div class="ro-banner__inner">
        <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
          <rect x="1" y="6" width="12" height="7" rx="1.5" stroke="currentColor" stroke-width="1.2"/>
          <path d="M3.5 6V4.5a3.5 3.5 0 0 1 7 0V6" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
        </svg>
        <p>
          <strong>Read-only connection.</strong>
          Schema editing, migrations, and data changes are disabled.
          Connect with a role that has write privileges to unlock everything.
        </p>
        <a href="/w/{slug}/connections/{connId}" class="ro-banner__link">Connection settings →</a>
      </div>
    </div>
  {/if}

  <!-- ── Privilege warnings (non-read-only ones) ── -->
  {#if privilegeWarnings.length > 0}
    <div class="priv-warnings">
      {#each privilegeWarnings as warning (warning)}
        <div class="priv-warning">
          <svg width="13" height="13" viewBox="0 0 13 13" fill="none">
            <path d="M6.5 1.5L11.5 11H1.5L6.5 1.5z" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round"/>
            <path d="M6.5 5v3M6.5 9.5v.5" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>
          </svg>
          <span>{warning}</span>
        </div>
      {/each}
    </div>
  {/if}

  <!-- ── Connection header ── -->
  <div class="conn-header">
    <div class="conn-header__left">
      <a href="/w/{slug}/connections" class="back-btn" aria-label="Back to connections">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
          <path d="M10 3L5 8l5 5" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      </a>
      <div class="conn-ident">
        <div class="conn-ident__name-row">
          <h1 class="conn-ident__name">{conn?.name ?? "Connection"}</h1>
          <div class="conn-status-pill" style="--sc: {connectionStatusColor(conn?.status)}">
            <span class="conn-status-dot" class:pulse={conn?.status === 'active'}></span>
            <span>{connectionStatusLabel(conn?.status)}</span>
          </div>
          {#if isReadOnly}
            <span class="ro-chip">
              <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
                <rect x="0.5" y="4.5" width="9" height="5" rx="1" stroke="currentColor" stroke-width="0.9"/>
                <path d="M2.5 4.5v-1a2.5 2.5 0 0 1 5 0v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
              </svg>
              Read-only
            </span>
          {/if}
        </div>
        <p class="conn-ident__meta">
          <span class="mono">{conn?.host}:{conn?.port}/{conn?.database}</span>
          <span class="sep">·</span>
          <span>{conn?.pg_version?.split(" ")[1] ?? conn?.pg_version ?? ""}</span>
          {#if conn?.cloud_provider && conn.cloud_provider !== "unknown"}
            <span class="sep">·</span>
            <span class="capitalize">{conn.cloud_provider.replace("_", " ")}</span>
          {/if}
        </p>
      </div>
    </div>

    <!-- Mobile nav toggle -->
    <button
      type="button"
      class="mobile-nav-toggle"
      onclick={() => (mobileNavOpen = !mobileNavOpen)}
      aria-label="Toggle navigation"
    >
      <svg width="18" height="18" viewBox="0 0 18 18" fill="none">
        <path d="M2 5h14M2 9h14M2 13h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
      </svg>
    </button>
  </div>

  <!-- ── Sub-navigation ── -->
  <nav class="conn-nav" class:conn-nav--open={mobileNavOpen} aria-label="Connection sections">
    <div class="conn-nav__inner">
      {#each navItems as item (item.segment)}
        {@const active = isActive(item.segment)}
        {@const gatedByBaseline = baselineRequired && item.baselineGated}
        {@const dimmed = (isReadOnly && item.writeOnly) || gatedByBaseline}
        <a
          href="/w/{slug}/connections/{connId}{item.segment ? `/${item.segment}` : ''}"
          class="conn-nav__item"
          class:conn-nav__item--active={active}
          class:conn-nav__item--dimmed={dimmed}
          onclick={() => (mobileNavOpen = false)}
          title={gatedByBaseline ? `${item.label} — disabled (baseline required)` : dimmed ? `${item.label} — disabled (read-only connection)` : item.label}
        >
          <!-- eslint-disable-next-line svelte/no-at-html-tags -->
          {@html item.icon}
          <span>{item.label}</span>
          {#if dimmed}
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" class="lock-icon">
              <rect x="0.5" y="4.5" width="9" height="5" rx="1" stroke="currentColor" stroke-width="0.9"/>
              <path d="M2.5 4.5v-1a2.5 2.5 0 0 1 5 0v1" stroke="currentColor" stroke-width="0.9" stroke-linecap="round"/>
            </svg>
          {/if}
        </a>
      {/each}
    </div>
  </nav>

  <!-- ── Page content ── -->
  <div class="conn-content">
    {#if baselineRequired}
      <div class="baseline-block">
        <div class="baseline-block__inner">
          <svg width="32" height="32" viewBox="0 0 14 14" fill="none">
            <path d="M7 1.5L12.5 3.7v3.1c0 3.3-2.3 5.9-5.5 6.7-3.2-.8-5.5-3.4-5.5-6.7V3.7L7 1.5z" stroke="currentColor" stroke-width="0.9" stroke-linejoin="round"/>
            <path d="M7 6v2.5M7 10.5v.5" stroke="currentColor" stroke-width="1" stroke-linecap="round"/>
          </svg>
          <h1>Baseline required</h1>
          <p>
            This connection needs a baseline schema snapshot before anything else here is available.
            {#if baselinePollTimedOut}
              This is taking longer than expected — you may need to retry it manually.
            {/if}
          </p>
          <div class="baseline-block__actions">
            <a href="/w/{slug}/connections/{connId}/migrations/governance?tab=baseline" class="baseline-block__btn baseline-block__btn--primary">
              Manage baseline
            </a>
            <a href="mailto:hello@calyphant.com?subject=Baseline+required+help" class="baseline-block__btn">
              Contact support
            </a>
          </div>
        </div>
      </div>
    {:else}
      {@render children()}
    {/if}
  </div>
</div>
</NetworkGuard>

<style>
  .conn-shell {
    display: flex;
    flex-direction: column;
    min-height: 0;
    flex: 1;
    /* .main-content (our parent) is a block with a definite height but no
       flex context, so `flex: 1` above is inert and .conn-shell would size to
       content. Pin it to the parent's height so the internal column resolves —
       .conn-content becomes the scroll owner and app-like pages (queries) can
       pin their own footer via height:100% instead of drifting with content. */
    height: 100%;
  }

  /* ── Read-only banner ── */
  .ro-banner {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-bottom: 1px solid var(--warning-border);
    padding: 0.5rem 1.5rem;
  }

  .ro-banner__inner {
    max-width: 1200px;
    margin: 0 auto;
    display: flex;
    align-items: center;
    gap: 0.625rem;
    flex-wrap: wrap;
    color: var(--warning);
    font-size: 0.8125rem;
    line-height: 1.4;
  }

  .ro-banner__inner svg { flex-shrink: 0; }

  .ro-banner__inner p {
    margin: 0;
    flex: 1;
    color: var(--text-secondary);
  }

  .ro-banner__inner strong { color: var(--text-primary); }

  .ro-banner__link {
    font-size: 0.75rem;
    font-weight: 600;
    color: var(--brand);
    text-decoration: none;
    white-space: nowrap;
    transition: color 0.15s;
  }

  .ro-banner__link:hover { color: var(--brand-hover); }

  /* ── Privilege warnings ── */
  .priv-warnings {
    display: flex;
    flex-direction: column;
    gap: 0;
    border-bottom: 1px solid var(--border);
  }

  .priv-warning {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    padding: 0.4375rem 1.5rem;
    background: color-mix(in oklab, var(--warning) 5%, var(--surface));
    color: var(--text-secondary);
    font-size: 0.8125rem;
    line-height: 1.5;
  }

  .priv-warning svg { flex-shrink: 0; color: var(--warning); margin-top: 1px; }

  /* ── Connection header ── */
  .conn-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 1rem 1.5rem;
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    position: sticky;
    top: 0;
    z-index: 20;
  }

  .conn-header__left {
    display: flex;
    align-items: center;
    gap: 0.875rem;
    min-width: 0;
    flex: 1;
  }

  .back-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    border-radius: var(--radius-sm);
    color: var(--text-muted);
    text-decoration: none;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    flex-shrink: 0;
    transition: color 0.15s, background 0.15s;
  }

  .back-btn:hover {
    color: var(--text-primary);
    background: var(--surface);
    border-color: var(--border-strong);
  }

  .conn-ident { min-width: 0; }

  .conn-ident__name-row {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-bottom: 2px;
  }

  .conn-ident__name {
    font-family: var(--font-mono);
    font-size: 1rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
    letter-spacing: -0.02em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .conn-status-pill {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 2px 8px;
    border-radius: 999px;
    background: color-mix(in oklab, var(--sc) 12%, transparent);
    border: 1px solid color-mix(in oklab, var(--sc) 30%, transparent);
    font-size: 0.6875rem;
    font-weight: 600;
    color: var(--sc);
    flex-shrink: 0;
  }

  .conn-status-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: currentColor;
    flex-shrink: 0;
  }

  .conn-status-dot.pulse {
    animation: status-pulse 2.5s ease-in-out infinite;
    box-shadow: 0 0 0 2px color-mix(in oklab, currentColor 20%, transparent);
  }

  @keyframes status-pulse {
    0%, 100% { box-shadow: 0 0 0 2px color-mix(in oklab, var(--sc) 20%, transparent); }
    50% { box-shadow: 0 0 0 4px color-mix(in oklab, var(--sc) 10%, transparent); }
  }

  .ro-chip {
    display: inline-flex;
    align-items: center;
    gap: 3px;
    padding: 2px 7px;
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

  .conn-ident__meta {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 0.75rem;
    color: var(--text-muted);
    margin: 0;
    flex-wrap: wrap;
  }

  .mono { font-family: var(--font-mono); font-size: 0.6875rem; }
  .sep { opacity: 0.4; }
  .capitalize { text-transform: capitalize; }

  .mobile-nav-toggle {
    display: none;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius-md);
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    cursor: pointer;
    flex-shrink: 0;
  }

  /* ── Sub-nav ── */
  .conn-nav {
    background: var(--surface);
    border-bottom: 1px solid var(--border);
    position: sticky;
    top: 61px; /* below conn-header */
    z-index: 19;
    overflow-x: auto;
    scrollbar-width: none;
  }

  .conn-nav::-webkit-scrollbar { display: none; }

  .conn-nav__inner {
    display: flex;
    align-items: center;
    gap: 0;
    padding: 0 1.5rem;
    max-width: 1200px;
    margin: 0 auto;
    min-width: max-content;
  }

  .conn-nav__item {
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
    position: relative;
  }

  .conn-nav__item:hover:not(.conn-nav__item--dimmed) {
    color: var(--text-primary);
  }

  .conn-nav__item--active {
    color: var(--brand);
    border-bottom-color: var(--brand);
    font-weight: 600;
  }

  .conn-nav__item--dimmed {
    opacity: 0.45;
    cursor: not-allowed;
    pointer-events: none;
  }

  .lock-icon {
    color: var(--text-muted);
    flex-shrink: 0;
  }

  /* ── Content area ── */
  .conn-content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }

  /* ── Baseline block (full-page) ── */
  .baseline-block {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 100%;
    padding: 2rem 1.5rem;
  }

  .baseline-block__inner {
    max-width: 420px;
    text-align: center;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.75rem;
    color: var(--warning);
  }

  .baseline-block__inner h1 {
    font-size: 1.125rem;
    font-weight: 700;
    color: var(--text-primary);
    margin: 0;
  }

  .baseline-block__inner p {
    font-size: 0.875rem;
    line-height: 1.6;
    color: var(--text-secondary);
    margin: 0;
  }

  .baseline-block__actions {
    display: flex;
    align-items: center;
    gap: 0.625rem;
    margin-top: 0.5rem;
  }

  .baseline-block__btn {
    display: inline-flex;
    align-items: center;
    padding: 0.5rem 1rem;
    border-radius: var(--radius-md);
    font-size: 0.8125rem;
    font-weight: 600;
    text-decoration: none;
    border: 1px solid var(--border);
    color: var(--text-secondary);
    background: var(--surface);
    transition: border-color 0.15s, color 0.15s, background 0.15s;
  }

  .baseline-block__btn:hover {
    border-color: var(--border-strong);
    color: var(--text-primary);
  }

  .baseline-block__btn--primary {
    background: var(--brand);
    color: #fff;
    border-color: var(--brand);
  }

  .baseline-block__btn--primary:hover {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
    color: #fff;
  }

  /* ── Responsive ── */
  @media (max-width: 768px) {
    .mobile-nav-toggle { display: flex; }

    .conn-nav {
      position: static;
      max-height: 0;
      overflow: hidden;
      transition: max-height 0.25s var(--ease-out);
    }

    .conn-nav--open {
      max-height: 400px;
      overflow-y: auto;
    }

    .conn-nav__inner {
      flex-direction: column;
      align-items: stretch;
      padding: 0.5rem 1rem;
      min-width: unset;
    }

    .conn-nav__item {
      padding: 0.75rem 0.625rem;
      border-bottom: 1px solid var(--border);
      border-left: 3px solid transparent;
    }

    .conn-nav__item--active {
      border-bottom-color: var(--border);
      border-left-color: var(--brand);
    }

    .conn-header {
      top: var(--topbar-h, 52px);
    }
  }

  @media (max-width: 640px) {
    .conn-header { padding: 0.75rem 1rem; }
    .conn-ident__meta { display: none; }
  }
</style>
