<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy, onMount, untrack } from "svelte";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type {
    ConnectionResponse,
    MigrationConflictStrategy,
    MigrationForceAuditResponse,
    MigrationResponse,
    TeamsWorkspace,
    TeamsWorkspaceMember,
    ValidateMigrationResponse,
  } from "#lib/api/index.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { goto, invalidateAll } from "$app/navigation";
  import MigrationDetailPanel from "#lib/components/migrations/MigrationDetailPanel.svelte";
  import MigrationApplyConfirmationModal from "#lib/components/migrations/MigrationApplyConfirmationModal.svelte";
  import MigrationRollbackConfirmationModal from "#lib/components/migrations/MigrationRollbackConfirmationModal.svelte";
  import MigrationDeleteConfirmationModal from "#lib/components/migrations/MigrationDeleteConfirmationModal.svelte";
  import {
    DETAIL_PANEL_TABS,
    createDetailFetchersFromApi,
    type DetailPanelTab,
    type MigrationDetailSnapshot,
  } from "#lib/stores/migrations/detail-state.svelte.ts";
  import { createConflictPanelFetchersFromApi } from "#lib/stores/migrations/conflict-panel-state.svelte.ts";
  import { schemaEpoch } from "#lib/stores/schema-epoch.svelte.ts";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived(page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived(page.data?.connectionId as string);
  const slug = $derived(page.data?.workspaceSlug as string);
  const workspace = $derived(page.data?.workspace as TeamsWorkspace | undefined);
  const currentUserId = $derived((page.data?.user?.id as string | undefined) ?? "");
  const migrationId = $derived(page.params.migrationId as string);
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);
  const governanceSettingsHref = $derived(
    `/w/${slug}/settings/migrations?tab=governance&connection=${connId}`
  );

  // Deep-linkable tab (?tab=sql). The panel snapshots its initial tab at
  // construction, so the panel is keyed on this below — in-page tab clicks
  // don't touch the URL and won't remount.
  const tabParam = $derived(page.url.searchParams.get("tab"));
  const initialTab: DetailPanelTab = $derived(
    tabParam && (DETAIL_PANEL_TABS as readonly string[]).includes(tabParam)
      ? (tabParam as DetailPanelTab)
      : "overview"
  );

  const detailFetchers = {
    ...createDetailFetchersFromApi(api.engine.migrations),
    // Audit-page endpoint, scoped to this migration — same override the
    // timeline modal wires, without which the events tab never loads.
    listEvents: (id: string, migId: string) =>
      api.engine.migrations.listEvents(id, { migration_id: migId }),
  };
  const conflictPanelFetchers = createConflictPanelFetchersFromApi(api.engine.migrations);

  const isReadOnly = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const viewerIsAdmin = $derived(["owner", "admin"].includes(workspace?.role ?? ""));

  // Members for the approval widget's reviewer names; the widget falls back
  // to the status headline until they load.
  let members = $state<TeamsWorkspaceMember[]>([]);
  let membersAborter: AbortController | null = null;

  // Live `/conflicts` resolution union for the resolve tab — the timeline
  // passes its own snapshot; this route fetches it once per connection.
  let resolutionOptions = $state<readonly MigrationConflictStrategy[] | undefined>(undefined);
  let conflictsAborter: AbortController | null = null;

  const approvalWidgetFetchers = {
    approvalStatus: (id: string, migId: string) => api.engine.migrations.approvalStatus(id, migId),
    createApprovalRequest: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.createApprovalRequest>[2]
    ) => api.engine.migrations.createApprovalRequest(id, migId, body),
    reviewApproval: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.reviewApproval>[2]
    ) => api.engine.migrations.reviewApproval(id, migId, body),
    cancelApproval: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.cancelApproval>[2]
    ) => api.engine.migrations.cancelApproval(id, migId, body),
    listApprovalComments: (
      id: string,
      migId: string,
      params: Parameters<typeof api.engine.migrations.listApprovalComments>[2]
    ) => api.engine.migrations.listApprovalComments(id, migId, params),
    addApprovalComment: (
      id: string,
      migId: string,
      body: Parameters<typeof api.engine.migrations.addApprovalComment>[2]
    ) => api.engine.migrations.addApprovalComment(id, migId, body),
  };

  // Doc: resolve / rename → "clear conflict indicators, enable Apply. Refetch
  // migration list and conflict report after resolution." On this standalone
  // route the migration list lives on the timeline page — we bump the schema
  // epoch and invalidate SvelteKit load functions so the timeline is fresh
  // when the user navigates back. panelEpoch remounts the panel itself so the
  // data on THIS page is fresh too (the panel has no external refresh handle).
  let panelEpoch = $state(0);
  function refreshAfterConflictMutation() {
    schemaEpoch.bump(connId);
    panelEpoch += 1;
    void invalidateAll();
  }
  function handleConflictResolved() {
    refreshAfterConflictMutation();
  }
  function handleConflictRenameApplied() {
    refreshAfterConflictMutation();
  }
  function handleConflictSplit() {
    // Doc: "On success, remove the original migration from the list and add
    // the new migrations." The original migration id is now superseded — this
    // detail page becomes stale, so redirect to the timeline.
    refreshAfterConflictMutation();
    void goto(timelineHref);
  }

  // Route-level not-found: the detail panel already tracks the not_found
  // state; this page mirrors it into a full-page treatment (per § 4.1.2
  // acceptance: "adds route-level not-found handling and back-to-timeline
  // link") instead of only the panel's inline "Not found" header.
  let panelSnapshot = $state<MigrationDetailSnapshot | null>(null);
  const isNotFound = $derived(panelSnapshot?.migration.status === "not_found");
  const isLoading = $derived(
    panelSnapshot?.migration.status === "loading" || panelSnapshot?.migration.status === "idle"
  );
  const loadedMigration = $derived<MigrationResponse | null>(
    panelSnapshot?.migration.status === "loaded" ? panelSnapshot.migration.data : null
  );

  function onSnapshot(snapshot: MigrationDetailSnapshot) {
    panelSnapshot = snapshot;
  }

  // Approval-widget context — mirrors the timeline modal so this route gets
  // the full request/review/cancel/comments UI instead of the headline
  // fallback. Write actions need a writable connection; on read-only the tab
  // falls back to the headline rather than offering buttons that only 403.
  const detailApprovalWidget = $derived(
    currentUserId && loadedMigration && !isReadOnly
      ? {
          currentUserId,
          riskLevel: null,
          members,
          fetchers: approvalWidgetFetchers,
          classifyFailure: (f: Parameters<typeof api.engine.migrations.classifyFailure>[0]) =>
            api.engine.migrations.classifyFailure(f),
          migrationLabel: loadedMigration.label,
          migrationVersion: loadedMigration.version,
        }
      : undefined
  );

  // ── Apply / Rollback / Delete ──────────────────────────────────────────
  // The timeline gates these per row; here the loaded snapshot drives the
  // same gates and the modals re-check via the API response.
  let applyOpen = $state(false);
  let rollbackOpen = $state(false);
  let deleteOpen = $state(false);
  const applyDisabled = $derived(
    !loadedMigration || isReadOnly || loadedMigration.applied
  );
  const applyDisabledReason = $derived(
    !loadedMigration
      ? null
      : isReadOnly
        ? "Read-only connection — apply needs a role with write access."
        : loadedMigration.applied
          ? "Already applied — rollback first to re-apply."
          : null
  );
  const rollbackDisabled = $derived(
    !loadedMigration || isReadOnly || !loadedMigration.applied
  );
  const rollbackDisabledReason = $derived(
    !loadedMigration
      ? null
      : isReadOnly
        ? "Read-only connection."
        : !loadedMigration.applied
          ? "Nothing to roll back — this migration isn't applied."
          : null
  );
  const deleteDisabled = $derived(
    !loadedMigration || isReadOnly || loadedMigration.applied
  );
  const deleteDisabledReason = $derived(
    !loadedMigration
      ? null
      : isReadOnly
        ? "Read-only connection."
        : loadedMigration.applied
          ? "Applied — roll it back before deleting."
          : null
  );

  function handleApplySuccess() {
    applyOpen = false;
    refreshAfterConflictMutation();
  }
  function handleRollbackSuccess() {
    rollbackOpen = false;
    refreshAfterConflictMutation();
  }
  function handleDeleteSuccess() {
    deleteOpen = false;
    void goto(timelineHref);
  }

  // ── Prev / next within the connection's migration order ────────────────
  let siblings = $state<MigrationResponse[]>([]);
  let siblingsLoading = $state(true);
  let siblingsAborter: AbortController | null = null;
  const siblingIndex = $derived(siblings.findIndex((m) => m.id === migrationId));
  const prevMigration = $derived(siblingIndex > 0 ? siblings[siblingIndex - 1] : null);
  const nextMigration = $derived(
    siblingIndex >= 0 && siblingIndex < siblings.length - 1 ? siblings[siblingIndex + 1] : null
  );
  async function loadSiblings(signal: AbortSignal): Promise<void> {
    siblingsLoading = true;
    try {
      const result = await api.engine.migrations.list(connId);
      if (signal.aborted) return;
      siblings = result.ok ? (result.data ?? []) : [];
    } catch {
      if (!signal.aborted) siblings = [];
    } finally {
      if (!signal.aborted) siblingsLoading = false;
    }
  }

  // ── Validate syntax (POST /{id}/validate on the loaded up_sql) ─────────
  let validating = $state(false);
  let validation = $state<ValidateMigrationResponse | null>(null);
  let validationAborter: AbortController | null = null;
  async function validateSyntax(): Promise<void> {
    const upSql = loadedMigration?.up_sql;
    if (!upSql || validating) return;
    validationAborter?.abort();
    const current = new AbortController();
    validationAborter = current;
    validating = true;
    validation = null;
    try {
      const result = await api.engine.migrations.validate(
        connId,
        { up_sql: upSql },
        undefined,
        current.signal
      );
      if (current.signal.aborted) return;
      if (result.ok) validation = result.data;
    } catch {
      // Network/abort — the inline area simply stays empty; no toast from a
      // read-only diagnostic action.
    } finally {
      if (validationAborter === current) validating = false;
    }
  }

  // ── Force-apply history for this migration ─────────────────────────────
  let forceAudits = $state<MigrationForceAuditResponse[]>([]);
  let forceAuditsLoading = $state(true);
  let forceAuditsError = $state<string | null>(null);
  let forceAuditsAborter: AbortController | null = null;
  async function loadForceAudits(migId: string, signal: AbortSignal): Promise<void> {
    forceAuditsLoading = true;
    forceAuditsError = null;
    try {
      const result = await api.engine.migrations.listForceAudits(connId, {
        migration_id: migId,
        limit: 20,
      });
      if (signal.aborted) return;
      if (result.ok) {
        const list = result.data as { items?: MigrationForceAuditResponse[] };
        forceAudits = list.items ?? [];
      } else {
        forceAuditsError = result.error.error ?? "Couldn't load force-apply history.";
      }
    } catch {
      if (!signal.aborted) forceAuditsError = "Network error loading force-apply history.";
    } finally {
      if (!signal.aborted) forceAuditsLoading = false;
    }
  }

  onMount(() => {
    const membersController = new AbortController();
    membersAborter = membersController;
    if (workspace?.id) {
      api.iam.teams
        .listWorkspaceMembers(workspace.id)
        .then((result) => {
          if (membersController.signal.aborted) return;
          if (result.ok) members = result.data.members ?? [];
        })
        .catch(() => {});
    }
    const conflictsController = new AbortController();
    conflictsAborter = conflictsController;
    api.engine.migrations
      .conflicts(connId)
      .then((result) => {
        if (conflictsController.signal.aborted) return;
        if (result.ok) resolutionOptions = result.data.resolution_options;
      })
      .catch(() => {});
    const siblingsController = new AbortController();
    siblingsAborter = siblingsController;
    void loadSiblings(siblingsController.signal);
  });

  // Migration-scoped reloads when navigating prev/next (same component
  // instance — onMount does not re-run).
  $effect(() => {
    const migId = migrationId;
    untrack(() => {
      validation = null;
      forceAuditsAborter?.abort();
      const current = new AbortController();
      forceAuditsAborter = current;
      void loadForceAudits(migId, current.signal);
    });
  });

  onDestroy(() => {
    // Panel owns its own state disposal; this hook is only here so any future
    // per-page workers (e.g., a page-scoped event registration) get a home.
    untrack(() => (panelSnapshot = null));
    membersAborter?.abort();
    conflictsAborter?.abort();
    siblingsAborter?.abort();
    validationAborter?.abort();
    forceAuditsAborter?.abort();
  });
</script>

<svelte:head>
  <title>
    {panelSnapshot?.migration.status === "loaded"
      ? `${panelSnapshot.migration.data.version} — Migration`
      : isNotFound
        ? "Migration not found"
        : "Migration"}
    — {conn?.name ?? "Connection"}
  </title>
</svelte:head>

<div class="mig-detail-page">
  <nav class="mig-detail-page__breadcrumbs" aria-label="Breadcrumbs">
    <a href={timelineHref}>← Back to timeline</a>
    <span class="mig-detail-page__sibling-nav">
      {#if siblingsLoading}
        <span class="mig-detail-page__hint">…</span>
      {:else if siblingIndex >= 0}
        {#if prevMigration}
          <a
            href={`/w/${slug}/connections/${connId}/migrations/${prevMigration.id}`}
            title={`${prevMigration.version} · ${prevMigration.label}`}
            >← Prev</a
          >
        {:else}
          <span class="mig-detail-page__sibling-nav--off" aria-hidden="true">← Prev</span>
        {/if}
        {#if nextMigration}
          <a
            href={`/w/${slug}/connections/${connId}/migrations/${nextMigration.id}`}
            title={`${nextMigration.version} · ${nextMigration.label}`}
            >Next →</a
          >
        {:else}
          <span class="mig-detail-page__sibling-nav--off" aria-hidden="true">Next →</span>
        {/if}
      {/if}
    </span>
  </nav>

  {#if loadedMigration}
    <div class="mig-detail-page__actions" role="group" aria-label="Migration actions">
      <button
        type="button"
        class="btn btn-primary btn-sm"
        disabled={applyDisabled}
        title={applyDisabledReason ?? "Apply this migration"}
        onclick={() => (applyOpen = true)}
      >
        {loadedMigration.applied ? "Applied" : "Apply"}
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        disabled={rollbackDisabled}
        title={rollbackDisabledReason ?? "Roll back this migration"}
        onclick={() => (rollbackOpen = true)}
      >
        Rollback
      </button>
      <button
        type="button"
        class="btn btn-danger-ghost btn-sm"
        disabled={deleteDisabled}
        title={deleteDisabledReason ?? "Delete this migration"}
        onclick={() => (deleteOpen = true)}
      >
        Delete
      </button>
      {#if loadedMigration.up_sql}
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          disabled={validating}
          onclick={validateSyntax}
        >
          {validating ? "Validating…" : "Validate syntax"}
        </button>
      {/if}
      {#if isReadOnly}
        <span class="mig-detail-page__hint">Read-only connection — mutations disabled.</span>
      {/if}
    </div>
    {#if validation}
      <p
        class="mig-detail-page__validation"
        class:mig-detail-page__validation--ok={validation.syntax_valid}
        class:mig-detail-page__validation--bad={!validation.syntax_valid}
        role="status"
      >
        {validation.syntax_valid
          ? "SQL syntax valid."
          : (validation.validation_error ?? "SQL syntax invalid.")}
      </p>
    {/if}
  {/if}

  {#if isNotFound}
    <section class="mig-detail-page__not-found" role="alert">
      <h1>Migration not found</h1>
      <p>
        The migration you tried to open no longer exists on this connection. It may have been
        deleted, superseded by a split or squash, or the link is stale.
      </p>
      <a href={timelineHref} class="mig-detail-page__cta">Return to migrations timeline</a>
    </section>
  {:else}
    {#key `${migrationId}|${initialTab}|${panelEpoch}`}
      <MigrationDetailPanel
        connectionId={connId}
        {migrationId}
        fetchers={detailFetchers}
        {conflictPanelFetchers}
        {onSnapshot}
        initialTab={initialTab}
        approvalWidget={detailApprovalWidget}
        conflictResolutionOptions={resolutionOptions}
        onConflictResolved={handleConflictResolved}
        onConflictSplit={handleConflictSplit}
        onConflictRenameApplied={handleConflictRenameApplied}
      />
    {/key}
    {#if isLoading}
      <p class="mig-detail-page__hint" aria-live="polite">Loading migration…</p>
    {/if}
    <section class="mig-detail-page__history" aria-label="Force-apply history">
      <h2 class="mig-detail-page__history-title">Force-apply history</h2>
      {#if forceAuditsLoading}
        <p class="mig-detail-page__hint" aria-live="polite">Loading history…</p>
      {:else if forceAuditsError}
        <p class="mig-detail-page__error" role="alert">
          {forceAuditsError}
          <button
            type="button"
            class="mig-detail-page__link-action"
            onclick={() => {
              forceAuditsAborter?.abort();
              const current = new AbortController();
              forceAuditsAborter = current;
              void loadForceAudits(migrationId, current.signal);
            }}
          >
            Retry
          </button>
        </p>
      {:else if forceAudits.length === 0}
        <p class="mig-detail-page__hint">No force-applies recorded for this migration.</p>
      {:else}
        <ul class="mig-detail-page__history-list">
          {#each forceAudits as audit (audit.id)}
            <li class="mig-detail-page__history-item">
              <span
                class="mig-detail-page__risk"
                data-risk={audit.risk_level ?? "unknown"}
                >{audit.risk_level ?? "unknown"}</span
              >
              <span class="mig-detail-page__history-reason">{audit.reason}</span>
              <span class="mig-detail-page__history-meta">
                {audit.forced_by ?? "system"} ·
                {Number.isNaN(new Date(audit.created_at).getTime())
                  ? audit.created_at
                  : new Date(audit.created_at).toLocaleString(undefined, {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
              </span>
            </li>
          {/each}
        </ul>
      {/if}
    </section>
  {/if}
</div>

{#if applyOpen && loadedMigration}
  {@const target = loadedMigration}
  {#key target.id}
    <MigrationApplyConfirmationModal
      connectionId={connId}
      migration={target}
      fetch={(id, migId, body, signal) =>
        api.engine.migrations.apply(id, migId, body, undefined, signal)}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      viewerIsAdmin={viewerIsAdmin}
      applyLeaseState={target.apply_lease_state ?? null}
      {governanceSettingsHref}
      onSuccess={handleApplySuccess}
      onClose={() => (applyOpen = false)}
    />
  {/key}
{/if}

{#if rollbackOpen && loadedMigration}
  {@const target = loadedMigration}
  {#key target.id}
    <MigrationRollbackConfirmationModal
      connectionId={connId}
      migration={target}
      fetch={(id, migId, signal) => api.engine.migrations.rollback(id, migId, undefined, signal)}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      applyLeaseState={target.apply_lease_state ?? null}
      onSuccess={handleRollbackSuccess}
      onClose={() => (rollbackOpen = false)}
    />
  {/key}
{/if}

{#if deleteOpen && loadedMigration}
  {@const target = loadedMigration}
  {#key target.id}
    <MigrationDeleteConfirmationModal
      connectionId={connId}
      migration={target}
      fetch={(id, migId, signal) => api.engine.migrations.delete(id, migId, undefined, signal)}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleDeleteSuccess}
      onClose={() => (deleteOpen = false)}
    />
  {/key}
{/if}

<style>
  .mig-detail-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1000px;
    margin: 0 auto;
    width: 100%;
  }

  .mig-detail-page__breadcrumbs a {
    color: var(--text-secondary);
    font-size: 0.8125rem;
    text-decoration: none;
    padding: 3px 8px;
    border-radius: 6px;
    border: 1px solid transparent;
  }

  .mig-detail-page__breadcrumbs a:hover {
    color: var(--text-primary);
    background: var(--surface-subtle);
    border-color: var(--border);
  }

  .mig-detail-page__breadcrumbs {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .mig-detail-page__sibling-nav {
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
  }

  .mig-detail-page__sibling-nav--off {
    font-size: 0.8125rem;
    color: var(--text-muted);
    opacity: 0.45;
    padding: 3px 8px;
  }

  .mig-detail-page__actions {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .mig-detail-page__validation {
    margin: 0;
    font-size: 0.8125rem;
    padding: 0.5rem 0.875rem;
    border-radius: var(--radius-md, 8px);
    border: 1px solid;
  }

  .mig-detail-page__validation--ok {
    background: var(--success-subtle);
    color: var(--success);
    border-color: var(--success-border);
  }

  .mig-detail-page__validation--bad {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  .mig-detail-page__history {
    display: grid;
    gap: 0.5rem;
  }

  .mig-detail-page__history-title {
    margin: 0;
    font-size: 0.875rem;
    font-weight: 700;
    color: var(--text-primary);
  }

  .mig-detail-page__history-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 0.375rem;
  }

  .mig-detail-page__history-item {
    display: flex;
    align-items: baseline;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border);
    border-radius: var(--radius-md, 8px);
    background: var(--surface);
    font-size: 0.8125rem;
  }

  .mig-detail-page__risk {
    font-size: 0.625rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 1px 7px;
    border-radius: 999px;
    border: 1px solid var(--border);
    color: var(--text-muted);
    flex-shrink: 0;
  }

  .mig-detail-page__risk[data-risk="destructive"],
  .mig-detail-page__risk[data-risk="critical"] {
    background: var(--error-subtle);
    color: var(--error);
    border-color: var(--error-border);
  }

  .mig-detail-page__risk[data-risk="risky"],
  .mig-detail-page__risk[data-risk="high"],
  .mig-detail-page__risk[data-risk="elevated"] {
    background: var(--warning-subtle);
    color: var(--warning);
    border-color: var(--warning-border);
  }

  .mig-detail-page__history-reason {
    color: var(--text-primary);
    flex: 1;
    min-width: 12ch;
  }

  .mig-detail-page__history-meta {
    color: var(--text-muted);
    font-size: 0.75rem;
  }

  .mig-detail-page__error {
    margin: 0;
    color: var(--error);
    font-size: 0.8125rem;
    display: inline-flex;
    align-items: baseline;
    gap: 0.375rem;
  }

  .mig-detail-page__link-action {
    background: none;
    border: none;
    padding: 0;
    color: inherit;
    text-decoration: underline;
    cursor: pointer;
    font: inherit;
  }

  .mig-detail-page__not-found {
    padding: 2.5rem 1.75rem;
    text-align: center;
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    background: var(--surface);
    display: grid;
    justify-items: center;
    gap: 0.75rem;
  }

  .mig-detail-page__not-found h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
    color: var(--text-primary);
  }

  .mig-detail-page__not-found p {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
    max-width: 42ch;
    line-height: 1.55;
  }

  .mig-detail-page__cta {
    display: inline-flex;
    align-items: center;
    padding: 0.5rem 1rem;
    border-radius: var(--radius-md, 8px);
    font-size: 0.8125rem;
    font-weight: 600;
    text-decoration: none;
    background: var(--brand);
    color: #fff;
    border: 1px solid var(--brand);
  }

  .mig-detail-page__cta:hover {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
  }

  .mig-detail-page__hint {
    margin: 0;
    color: var(--text-muted);
    font-size: 0.8125rem;
    text-align: center;
  }
</style>
