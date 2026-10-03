<script lang="ts">
  import { page } from "$app/stores";
  import { onDestroy, untrack } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import type { ConnectionResponse } from "$lib/api";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { goto, invalidateAll } from "$app/navigation";
  import MigrationDetailPanel from "$lib/components/migrations/MigrationDetailPanel.svelte";
  import {
    createDetailFetchersFromApi,
    type MigrationDetailSnapshot,
  } from "$lib/stores/migrations/detail-state.svelte";
  import { createConflictPanelFetchersFromApi } from "$lib/stores/migrations/conflict-panel-state.svelte";
  import { schemaEpoch } from "$lib/stores/schema-epoch.svelte";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const migrationId = $derived($page.params.migrationId as string);
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);

  const detailFetchers = createDetailFetchersFromApi(api.engine.migrations);
  const conflictPanelFetchers = createConflictPanelFetchersFromApi(api.engine.migrations);

  // Doc: resolve / rename → "clear conflict indicators, enable Apply. Refetch
  // migration list and conflict report after resolution." On this standalone
  // route the migration list lives on the timeline page — we bump the schema
  // epoch and invalidate SvelteKit load functions so the timeline is fresh
  // when the user navigates back.
  function refreshAfterConflictMutation() {
    schemaEpoch.bump(connId);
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

  function onSnapshot(snapshot: MigrationDetailSnapshot) {
    panelSnapshot = snapshot;
  }

  onDestroy(() => {
    // Panel owns its own state disposal; this hook is only here so any future
    // per-page workers (e.g., a page-scoped event registration) get a home.
    untrack(() => (panelSnapshot = null));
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
  </nav>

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
    <MigrationDetailPanel
      connectionId={connId}
      {migrationId}
      fetchers={detailFetchers}
      {conflictPanelFetchers}
      {onSnapshot}
      onConflictResolved={handleConflictResolved}
      onConflictSplit={handleConflictSplit}
      onConflictRenameApplied={handleConflictRenameApplied}
    />
    {#if isLoading}
      <p class="mig-detail-page__hint" aria-live="polite">Loading migration…</p>
    {/if}
  {/if}
</div>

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
