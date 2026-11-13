<script lang="ts">
  import { page } from "$app/state";
  import { onDestroy, onMount, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { createCalyphantApi } from "#lib/api/index.ts";
  import type {
    ConnectionResponse,
    MigrationSeriesCompareResponse,
    MigrationSeriesResponse,
  } from "#lib/api/types.ts";
  import { readAccessToken } from "#lib/utils/auth-cookies.ts";
  import { createMigrationEventRefreshDispatcher } from "#lib/stores/migrations/event-refresh-dispatcher.svelte.ts";
  import {
    createMigrationSeriesState,
    createSeriesFetchersFromApi,
  } from "#lib/stores/migrations/series-state.svelte.ts";
  import { createSeriesLanesViewState } from "#lib/stores/migrations/series-lanes-view-state.svelte.ts";
  import { toSeriesLanesViewModel } from "#lib/domain/migrations/series-lanes-view-model.ts";
  import MigrationSeriesCreateModal from "#lib/components/migrations/MigrationSeriesCreateModal.svelte";
  import MigrationSeriesEditModal from "#lib/components/migrations/MigrationSeriesEditModal.svelte";
  import MigrationSeriesActivateModal from "#lib/components/migrations/MigrationSeriesActivateModal.svelte";
  import MigrationSeriesArchiveModal from "#lib/components/migrations/MigrationSeriesArchiveModal.svelte";
  import MigrationSeriesRestoreModal from "#lib/components/migrations/MigrationSeriesRestoreModal.svelte";
  import MigrationSeriesRebaseModal from "#lib/components/migrations/MigrationSeriesRebaseModal.svelte";
  import MigrationSeriesMergeModal from "#lib/components/migrations/MigrationSeriesMergeModal.svelte";
  import SeriesLanesRail from "#lib/components/migrations/series-lanes/SeriesLanesRail.svelte";
  import SeriesLanesCenter from "#lib/components/migrations/series-lanes/SeriesLanesCenter.svelte";
  import SeriesOperatePanel from "#lib/components/migrations/series-lanes/SeriesOperatePanel.svelte";
  import Modal from "#lib/components/ui/Modal.svelte";
  import type { MigrationSeriesStatus } from "#lib/api/types.ts";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived(page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived(page.data?.connectionId as string);
  const slug = $derived(page.data?.workspaceSlug as string);
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);

  // svelte-ignore state_referenced_locally
  const initialConnId = connId;

  const dispatcher = createMigrationEventRefreshDispatcher();
  const seriesState = createMigrationSeriesState({
    connectionId: initialConnId,
    fetchers: createSeriesFetchersFromApi(api.engine.migrations),
    eventDispatcher: dispatcher,
  });

  // Lane visibility + rail filters — per-viewer ephemera the tree state
  // doesn't need to know about. Persisted per-connection in sessionStorage.
  const lanesView = createSeriesLanesViewState({ connectionId: initialConnId });

  onDestroy(() => {
    lanesView.dispose();
    seriesState.dispose();
    dispatcher.dispose();
  });

  // The series store fetches at construction, which also runs on the server
  // during SSR — where readAccessToken() is null (cookies live on document),
  // so the server render hydrates an error snapshot. Re-fetch once on mount
  // when that happened; on plain client nav the initial load is already in
  // flight or loaded, so this is a no-op there.
  onMount(() => {
    const list = seriesState.snapshot.list;
    const tree = seriesState.snapshot.tree;
    if (list.status === "error" || tree.status === "error") {
      seriesState.refresh();
    }
  });

  // ── ?series= deep link ────────────────────────────────────────────────
  // URL is the source of truth: an inbound `?series=<id>` selects that
  // series; selecting another lane pushes the new value with replaceState.
  $effect(() => {
    const wanted = page.url.searchParams.get("series");
    untrack(() => {
      const current = seriesState.snapshot.selectedSeriesId;
      if (wanted && wanted !== current) {
        seriesState.selectSeries(wanted);
      } else if (!wanted && current) {
        seriesState.selectSeries(null);
      }
    });
  });

  $effect(() => {
    const selected = seriesState.snapshot.selectedSeriesId;
    const currentParam = page.url.searchParams.get("series");
    const migration = lanesView.snapshot.selectedMigrationId;
    const migrationParam = page.url.searchParams.get("migration");
    if (selected === currentParam && migration === migrationParam) return;
    untrack(() => {
      // Single outbound URL sync for BOTH series and migration params.
      // These used to be two effects each firing their own goto; a card
      // click changes both at once, and the migration-only goto landed
      // without ?series= — the inbound effect above read wanted=null and
      // deselected the series the click had just set. One goto carrying
      // both params makes that intermediate state unrepresentable.
      const url = new URL(page.url.href);
      if (selected) url.searchParams.set("series", selected);
      else url.searchParams.delete("series");
      if (migration) url.searchParams.set("migration", migration);
      else url.searchParams.delete("migration");
      void goto(url, { replace: true, reset: false });
    });
  });

  // ── ?migration= deep link ─────────────────────────────────────────────
  // Inbound only: the outbound half lives in the combined effect above.
  const selectedMigrationIdParam = $derived(page.url.searchParams.get("migration"));
  $effect(() => {
    const wanted = selectedMigrationIdParam;
    untrack(() => {
      if (wanted !== lanesView.snapshot.selectedMigrationId) {
        lanesView.selectMigration(wanted);
      }
    });
  });

  // ── Tree → lanes view model (pure derivation, identity is stable) ─────
  const treeData = $derived(
    seriesState.snapshot.tree.status === "loaded" ? seriesState.snapshot.tree.data : null
  );
  const treeVm = $derived(treeData ? toSeriesLanesViewModel(treeData) : null);

  const activeSeriesId = $derived(treeVm?.activeSeriesId ?? null);
  const selectedDetail = $derived(
    seriesState.snapshot.selected.status === "loaded" ? seriesState.snapshot.selected.data : null
  );

  // Seed visible defaults (active lane expanded) and prune stale ids every
  // time a fresh tree lands — covers archive/merge outside this tab.
  $effect(() => {
    const vm = treeVm;
    if (!vm) return;
    untrack(() => {
      lanesView.ensureVisibleDefaults({
        activeSeriesId: vm.activeSeriesId,
        rootSeriesId: vm.rootSeriesId,
      });
      // Transient membership sets — never stored in reactive state, so
      // SvelteSet per-key tracking would add overhead for no benefit.

      const known = new Set(vm.lanes.map((lane) => lane.seriesId));
      lanesView.pruneUnknown(known);
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      const knownMigrations = new Set<string>();
      for (const lane of vm.lanes) {
        for (const migration of lane.migrations) knownMigrations.add(migration.id);
      }
      lanesView.pruneSelectedMigration(knownMigrations);
      const selected = seriesState.snapshot.selectedSeriesId;
      if (selected && known.has(selected)) lanesView.ensureVisible(selected);
    });
  });

  // ── Divergent-heads banner (GET .../conflicts) ────────────────────────
  // The tree endpoint carries `conflict_edges` but NOT `has_divergent_heads`
  // — that signal lives on the conflicts endpoint, fetched alongside the
  // tree so the rail banner stays backend-authoritative and always visible.
  interface DivergentSnapshot {
    phase: "idle" | "loading" | "loaded" | "error";
    hasDivergentHeads: boolean;
    divergentHeadVersions: string[];
    message: string | null;
  }
  let divergent = $state<DivergentSnapshot>({
    phase: "idle",
    hasDivergentHeads: false,
    divergentHeadVersions: [],
    message: null,
  });
  let divergentGeneration = 0;

  async function loadDivergent(connectionId: string): Promise<void> {
    const genAtStart = ++divergentGeneration;
    divergent = { ...divergent, phase: "loading", message: null };
    try {
      const result = await api.engine.migrations.conflicts(connectionId);
      if (genAtStart !== divergentGeneration) return;
      if (result.ok) {
        divergent = {
          phase: "loaded",
          hasDivergentHeads: result.data.has_divergent_heads,
          divergentHeadVersions: result.data.divergent_head_versions,
          message: null,
        };
      } else {
        const detail = result.error.detail;
        divergent = {
          phase: "error",
          hasDivergentHeads: false,
          divergentHeadVersions: [],
          message: typeof detail === "string" ? detail : result.error.error,
        };
      }
    } catch (err) {
      if (genAtStart !== divergentGeneration) return;
      divergent = {
        phase: "error",
        hasDivergentHeads: false,
        divergentHeadVersions: [],
        message: err instanceof Error ? err.message : "Network error",
      };
    }
  }

  // Refetch on connection change and on every fresh tree (keeps the banner
  // in step with refreshes, event fan-out, and rebase/merge outcomes).
  $effect(() => {
    const id = connId;
    // Track tree identity so background refreshes re-arm the banner.
    void treeData;
    untrack(() => {
      void loadDivergent(id);
    });
  });

  onDestroy(() => {
    divergentGeneration++;
  });

  // ── Rail + center derivations ──────────────────────────────────────────
  const railLanes = $derived(
    (treeVm?.lanes ?? []).filter((lane) => lanesView.matchesFilter(lane.raw))
  );
  const seriesNames = $derived.by(() => {
    const record: Record<string, string> = {};
    for (const lane of treeVm?.lanes ?? []) record[lane.seriesId] = lane.name;
    return record;
  });
  const centerLanes = $derived(
    (treeVm?.lanes ?? []).filter(
      (lane) =>
        (lanesView.snapshot.visibleSeriesIds?.has(lane.seriesId) ?? false) &&
        lanesView.matchesFilter(lane.raw)
    )
  );
  const centerIds = $derived(centerLanes.map((lane) => lane.seriesId));
  // Reads the reactive visible set so the pressed state re-evaluates on
  // every visibility change; the isolate memory itself is an ephemeral ref.
  const isolatedSeriesId = $derived.by(() => {
    void lanesView.snapshot.visibleSeriesIds;
    return lanesView.isolatedTo();
  });
  const centerForks = $derived(
    (treeVm?.forkMarkers ?? []).filter((marker) => centerIds.includes(marker.toSeriesId))
  );
  const centerMerges = $derived(
    (treeVm?.mergeMarkers ?? []).filter(
      (marker) => centerIds.includes(marker.fromSeriesId) || centerIds.includes(marker.toSeriesId)
    )
  );
  const centerConflicts = $derived(
    (treeVm?.conflictMarkers ?? []).filter(
      (marker) => centerIds.includes(marker.aSeriesId) || centerIds.includes(marker.bSeriesId)
    )
  );

  const compareTargets = $derived(
    (treeVm?.lanes ?? [])
      .map((lane) => lane.raw)
      .filter((row) => row.id !== seriesState.snapshot.selectedSeriesId)
  );
  const compareEntry = $derived(seriesState.currentCompare());

  function isSelectableWrite(row: MigrationSeriesResponse): boolean {
    return row.status === "active";
  }

  const isReadOnlyConnection = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const lock = $derived(seriesState.snapshot.operationLock);

  const blockedReason = $derived(
    isReadOnlyConnection
      ? "Read-only connection."
      : lock.locked
        ? `A series operation is in progress${lock.seriesId ? ` on series ${lock.seriesId}` : ""}. Activate, archive, and restore are paused until it settles.${lock.message ? ` — ${lock.message}` : ""}`
        : null
  );
  const seriesReadOnlyReason = $derived(
    selectedDetail && !isSelectableWrite(selectedDetail)
      ? `Series is ${selectedDetail.status}.`
      : null
  );

  const selectedError = $derived.by(() => {
    const status = seriesState.snapshot.selected;
    if (status.status !== "error") return null;
    return { message: status.message, onRetry: () => seriesState.refresh() };
  });
  const treeError = $derived.by(() => {
    const status = seriesState.snapshot.tree;
    if (status.status !== "error") return null;
    if ((treeVm?.laneCount ?? 0) > 0) return null;
    return { message: status.message, onRetry: () => seriesState.refresh() };
  });

  // ── Center callbacks ──────────────────────────────────────────────────
  function handleSelectSeries(id: string): void {
    seriesState.selectSeries(id);
  }

  // Detail modal: open whenever a series is selected; backdrop/Escape
  // close (via ui/Modal) deselects the series AND the migration so the
  // card highlight, the ?series=/`?migration=` params, and the modal all
  // settle together through the combined URL sync effect.
  const detailOpen = $derived(seriesState.snapshot.selectedSeriesId !== null);

  function handleCloseDetail(): void {
    // The embedded simulation owns an abort controller tied to the panel's
    // lifetime: dismissing mid-run would abort the flight and drop the
    // projection (plus any open inspector). Backdrop, Escape, and the close
    // button all funnel through here, so returning early locks them together
    // until the run settles — the panel shows the running state meanwhile.
    if (detailSimRunning) return;
    seriesState.selectSeries(null);
    lanesView.selectMigration(null);
  }

  function handleSelectMigration(migrationId: string | null, seriesId: string): void {
    lanesView.selectMigration(migrationId);
    if (seriesState.snapshot.selectedSeriesId !== seriesId) {
      seriesState.selectSeries(seriesId);
    }
  }

  function handleOpenMigration(migrationId: string): void {
    lanesView.selectMigration(migrationId);
    void goto(`${timelineHref}?migration=${migrationId}`);
  }

  function handleOpenCompare(sourceSeriesId: string, targetSeriesId: string): void {
    lanesView.ensureVisible(sourceSeriesId);
    seriesState.selectSeries(sourceSeriesId);
    seriesState.setCompareTarget(targetSeriesId);
  }

  function handleRailSearch(text: string): void {
    lanesView.setSearch(text);
  }

  function handleRailToggleStatus(status: MigrationSeriesStatus): void {
    lanesView.toggleStatus(status);
  }

  // ── Modal state ───────────────────────────────────────────────────────
  // True while the Series-details dialog's embedded simulation is running.
  // Locks that dialog's dismiss (see handleCloseDetail) so closing can't
  // abort the flight mid-run.
  let detailSimRunning = $state(false);
  let createModalOpen = $state(false);
  let editModalTarget: MigrationSeriesResponse | null = $state(null);
  let activateModalTarget: MigrationSeriesResponse | null = $state(null);
  let archiveModalTarget: MigrationSeriesResponse | null = $state(null);
  let restoreModalTarget: MigrationSeriesResponse | null = $state(null);
  let rebaseModalTarget: {
    target: MigrationSeriesResponse;
    compare: MigrationSeriesCompareResponse;
  } | null = $state(null);
  let mergeModalTarget: {
    target: MigrationSeriesResponse;
    compare: MigrationSeriesCompareResponse;
  } | null = $state(null);

  function handleCreated(series: MigrationSeriesResponse): void {
    seriesState.replaceSeries(series);
    createModalOpen = false;
    lanesView.ensureVisible(series.id);
    seriesState.selectSeries(series.id);
  }

  function handleEdited(series: MigrationSeriesResponse): void {
    seriesState.replaceSeries(series);
    editModalTarget = null;
  }

  function handleArchived(series: MigrationSeriesResponse): void {
    seriesState.replaceSeries(series);
    archiveModalTarget = null;
  }

  function handleRestored(series: MigrationSeriesResponse): void {
    seriesState.replaceSeries(series);
    restoreModalTarget = null;
  }

  function handleActivated(data: {
    previous_series: MigrationSeriesResponse | null;
    new_series: MigrationSeriesResponse;
  }): void {
    if (data.previous_series) seriesState.replaceSeries(data.previous_series);
    seriesState.replaceSeries(data.new_series);
    activateModalTarget = null;
    seriesState.refresh();
  }

  function handleRebaseMergeSuccess(data: {
    source_series: MigrationSeriesResponse;
    target_series: MigrationSeriesResponse;
  }): void {
    seriesState.replaceSeries(data.source_series);
    seriesState.replaceSeries(data.target_series);
    rebaseModalTarget = null;
    mergeModalTarget = null;
    seriesState.refresh();
  }
</script>

<svelte:head>
  <title>Series — {conn?.name ?? "Connection"}</title>
</svelte:head>

<div class="ser-page">
  <header class="ser-page__header">
    <div class="ser-page__title-row">
      <div>
        <h1>Migration series</h1>
        <p class="ser-page__hint">
          Branches of migrations for <code>{conn?.name ?? connId}</code>.
          <a class="ser-page__crumb" href={timelineHref}>← Timeline</a>
        </p>
      </div>
      <div class="ser-page__toolbar">
        {#if seriesState.snapshot.refreshing}
          <span class="ser-page__refreshing" aria-live="polite">Refreshing…</span>
        {/if}
        <button
          type="button"
          class="btn btn-primary"
          disabled={isReadOnlyConnection || lock.locked}
          title={isReadOnlyConnection
            ? "Read-only connection."
            : lock.locked
              ? "A series operation is in progress."
              : undefined}
          onclick={() => (createModalOpen = true)}
        >
          New series
        </button>
      </div>
    </div>

    {#if lock.locked}
      <div class="ser-page__banner ser-page__banner--warning" role="status">
        A series operation is in progress
        {lock.seriesId ? `on series ${lock.seriesId}` : ""}. Rebase, merge, and activate are paused
        until it settles.
        {#if lock.message}<span class="ser-page__banner-detail"> — {lock.message}</span>{/if}
      </div>
    {/if}

    {#if seriesState.snapshot.list.status === "error" && seriesState.snapshot.list.failureType === "insufficient_role"}
      <div class="ser-page__banner ser-page__banner--error" role="alert">
        You don't have access to view series on this connection.
      </div>
    {:else if seriesState.snapshot.list.status === "error" && seriesState.snapshot.list.failureType === "series_limit_reached"}
      <div class="ser-page__banner ser-page__banner--error" role="alert">
        This workspace has hit its series limit. Archive an existing series to make room.
      </div>
    {:else if seriesState.snapshot.list.status === "error" && seriesState.snapshot.list.failureType === "invalid_migration_series_request"}
      <div class="ser-page__banner ser-page__banner--error" role="alert">
        The series request was rejected as invalid: {seriesState.snapshot.list.message}
      </div>
    {:else if seriesState.snapshot.list.status === "error"}
      <div class="ser-page__banner ser-page__banner--error" role="alert">
        Failed to load series: {seriesState.snapshot.list.message}
      </div>
    {/if}
  </header>

  {#if seriesState.snapshot.loading}
    <div class="ser-page__skeleton" role="status" aria-label="Loading series">
      <div class="ser-page__skeleton-rail">
        <div class="skeleton ser-page__skeleton-row"></div>
        <div class="skeleton ser-page__skeleton-row"></div>
        <div class="skeleton ser-page__skeleton-row"></div>
      </div>
      <div class="ser-page__skeleton-lanes">
        <div class="skeleton ser-page__skeleton-lane"></div>
        <div class="skeleton ser-page__skeleton-lane"></div>
      </div>
    </div>
  {:else if treeError}
    <div class="ser-page__error" role="alert">
      <h2>Couldn't load the series tree</h2>
      <p>{treeError.message}</p>
      <button type="button" class="btn btn-secondary btn-sm" onclick={treeError.onRetry}>
        Retry
      </button>
    </div>
  {:else if (treeVm?.laneCount ?? 0) === 0}
    <div class="ser-page__error" role="status">
      <h2>No series yet</h2>
      <p>Every connection starts with an implicit main branch. Create a series to fan out.</p>
      {#if !isReadOnlyConnection && !lock.locked}
        <button
          type="button"
          class="btn btn-primary btn-sm"
          onclick={() => (createModalOpen = true)}
        >
          Create your first series
        </button>
      {/if}
    </div>
  {:else}
    <div class="ser-page__body">
      <SeriesLanesRail
        lanes={railLanes}
        totalCount={treeVm?.laneCount ?? 0}
        visibleSeriesIds={lanesView.snapshot.visibleSeriesIds}
        selectedSeriesId={seriesState.snapshot.selectedSeriesId}
        filters={lanesView.snapshot.filters}
        divergent={{
          phase: divergent.phase,
          hasDivergentHeads: divergent.hasDivergentHeads,
          divergentHeadVersions: divergent.divergentHeadVersions,
          message: divergent.message,
          onRetry: () => void loadDivergent(connId),
        }}
        onToggleVisibility={(id) => lanesView.toggleSeriesVisibility(id)}
        onSelectSeries={handleSelectSeries}
        onShowAll={() => lanesView.showAll((treeVm?.lanes ?? []).map((lane) => lane.seriesId))}
        onSearch={handleRailSearch}
        onToggleStatus={handleRailToggleStatus}
        onClearFilters={() => lanesView.clearFilters()}
      />

      <SeriesLanesCenter
        lanes={centerLanes}
        forkMarkers={centerForks}
        mergeMarkers={centerMerges}
        conflictMarkers={centerConflicts}
        {seriesNames}
        visibleSeriesIds={lanesView.snapshot.visibleSeriesIds}
        selectedSeriesId={seriesState.snapshot.selectedSeriesId}
        selectedMigrationId={lanesView.snapshot.selectedMigrationId}
        {isolatedSeriesId}
        onSelectSeries={handleSelectSeries}
        onToggleIsolate={(id) => lanesView.toggleIsolate(id)}
        onSelectMigration={handleSelectMigration}
        onOpenMigration={handleOpenMigration}
        onOpenCompare={handleOpenCompare}
      />
    </div>
  {/if}
</div>

{#if detailOpen}
  <Modal title={selectedDetail?.name ?? "Series details"} size="lg" onclose={handleCloseDetail}>
    {#snippet body()}
      <SeriesOperatePanel
        bare
        series={selectedDetail}
        selectedLoading={seriesState.snapshot.selected.status === "loading"}
        {selectedError}
        isActiveSeries={selectedDetail ? selectedDetail.id === activeSeriesId : false}
        {blockedReason}
        {seriesReadOnlyReason}
        {compareTargets}
        compareTargetId={seriesState.snapshot.compareTargetId}
        {compareEntry}
        operationLocked={lock.locked}
        compareReadOnly={blockedReason !== null || seriesReadOnlyReason !== null}
        timelineHref={selectedDetail ? `${timelineHref}?series=${selectedDetail.id}` : timelineHref}
        simulateFetch={async (id, seriesId, body, signal) => {
          const result = await api.engine.migrations.simulateSeries(id, seriesId, body);
          if (signal.aborted) throw new DOMException("aborted", "AbortError");
          return result;
        }}
        onSimRunningChange={(running) => (detailSimRunning = running)}
        onSelectCompareTarget={(id) => seriesState.setCompareTarget(id)}
        onRefreshCompare={() =>
          seriesState.setCompareTarget(seriesState.snapshot.compareTargetId, { force: true })}
        onRebase={(target, compare) => {
          if (!selectedDetail) return;
          rebaseModalTarget = { target, compare };
        }}
        onMerge={(target, compare) => {
          if (!selectedDetail) return;
          mergeModalTarget = { target, compare };
        }}
        onEdit={() => {
          if (selectedDetail) editModalTarget = selectedDetail;
        }}
        onActivate={() => {
          if (selectedDetail) activateModalTarget = selectedDetail;
        }}
        onArchive={() => {
          if (selectedDetail) archiveModalTarget = selectedDetail;
        }}
        onRestore={() => {
          if (selectedDetail) restoreModalTarget = selectedDetail;
        }}
      />
    {/snippet}
  </Modal>
{/if}

{#if createModalOpen}
  <MigrationSeriesCreateModal
    connectionId={connId}
    fetch={async (id, body, signal) => {
      const result = await api.engine.migrations.createSeries(id, body);
      if (signal.aborted) throw new DOMException("aborted", "AbortError");
      return result;
    }}
    classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
    onSuccess={handleCreated}
    onClose={() => (createModalOpen = false)}
  />
{/if}

{#if editModalTarget}
  {@const target = editModalTarget}
  {#key target.id}
    <MigrationSeriesEditModal
      connectionId={connId}
      series={target}
      fetch={async (id, seriesId, body, signal) => {
        const result = await api.engine.migrations.updateSeries(id, seriesId, body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onSuccess={handleEdited}
      onClose={() => (editModalTarget = null)}
    />
  {/key}
{/if}

{#if activateModalTarget}
  {@const target = activateModalTarget}
  {#key target.id}
    <MigrationSeriesActivateModal
      connectionId={connId}
      series={target}
      fetch={async (id, seriesId, idempotencyKey, signal) => {
        const result = await api.engine.migrations.activateSeries(id, seriesId, idempotencyKey);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onOperationLock={(id, msg) => seriesState.markOperationLock(id, msg)}
      onSuccess={handleActivated}
      onClose={() => (activateModalTarget = null)}
    />
  {/key}
{/if}

{#if archiveModalTarget}
  {@const target = archiveModalTarget}
  {#key target.id}
    <MigrationSeriesArchiveModal
      connectionId={connId}
      series={target}
      fetch={async (id, seriesId, idempotencyKey, signal) => {
        const result = await api.engine.migrations.archiveSeries(id, seriesId, {
          idempotency_key: idempotencyKey,
        });
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onOperationLock={(id, msg) => seriesState.markOperationLock(id, msg)}
      onSuccess={handleArchived}
      onClose={() => (archiveModalTarget = null)}
    />
  {/key}
{/if}

{#if restoreModalTarget}
  {@const target = restoreModalTarget}
  {#key target.id}
    <MigrationSeriesRestoreModal
      connectionId={connId}
      series={target}
      fetch={async (id, seriesId, idempotencyKey, signal) => {
        const result = await api.engine.migrations.restoreSeries(id, seriesId, {
          idempotency_key: idempotencyKey,
        });
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onOperationLock={(id, msg) => seriesState.markOperationLock(id, msg)}
      onSuccess={handleRestored}
      onClose={() => (restoreModalTarget = null)}
    />
  {/key}
{/if}

{#if rebaseModalTarget && selectedDetail}
  {@const target = rebaseModalTarget}
  {#key `${selectedDetail.id}->${target.target.id}`}
    <MigrationSeriesRebaseModal
      connectionId={connId}
      sourceSeries={selectedDetail}
      targetSeries={target.target}
      referenceCompare={target.compare}
      compareFetcher={async (id, sourceId, targetId, signal) => {
        const result = await api.engine.migrations.compareSeries(id, sourceId, targetId);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      rebaseFetcher={async (id, sourceId, body, signal) => {
        const result = await api.engine.migrations.rebaseSeries(id, sourceId, body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onOperationLock={(id, msg) => seriesState.markOperationLock(id, msg)}
      onSuccess={handleRebaseMergeSuccess}
      onClose={() => (rebaseModalTarget = null)}
    />
  {/key}
{/if}

{#if mergeModalTarget && selectedDetail}
  {@const target = mergeModalTarget}
  {#key `${selectedDetail.id}->${target.target.id}`}
    <MigrationSeriesMergeModal
      connectionId={connId}
      sourceSeries={selectedDetail}
      targetSeries={target.target}
      referenceCompare={target.compare}
      compareFetcher={async (id, sourceId, targetId, signal) => {
        const result = await api.engine.migrations.compareSeries(id, sourceId, targetId);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      mergeFetcher={async (id, sourceId, body, signal) => {
        const result = await api.engine.migrations.mergeSeries(id, sourceId, body);
        if (signal.aborted) throw new DOMException("aborted", "AbortError");
        return result;
      }}
      classifyFailure={(f) => api.engine.migrations.classifyFailure(f)}
      onOperationLock={(id, msg) => seriesState.markOperationLock(id, msg)}
      onSuccess={handleRebaseMergeSuccess}
      onClose={() => (mergeModalTarget = null)}
    />
  {/key}
{/if}

<style>
  .ser-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1600px;
    margin: 0 auto;
    width: 100%;
  }

  .ser-page__header {
    display: grid;
    gap: 0.5rem;
  }

  .ser-page__title-row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .ser-page__title-row h1 {
    margin: 0;
    font-size: 1.25rem;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  .ser-page__hint {
    margin: 0.125rem 0 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .ser-page__crumb {
    margin-left: 0.5rem;
    color: var(--text-muted);
    text-decoration: none;
    font-size: 0.8125rem;
  }

  .ser-page__crumb:hover {
    color: var(--text-primary);
    text-decoration: underline;
  }

  .ser-page__toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .ser-page__refreshing {
    font-size: 0.75rem;
    color: var(--text-muted);
    margin-right: 0.25rem;
  }

  .ser-page__banner {
    padding: 0.5rem 0.75rem;
    border-radius: var(--radius-md, 8px);
    font-size: 0.8125rem;
    border: 1px solid var(--border);
  }

  .ser-page__banner--warning {
    background: color-mix(in oklab, var(--warning) 8%, var(--surface));
    border-color: var(--warning-border);
    color: var(--warning);
  }

  .ser-page__banner--error {
    background: color-mix(in oklab, var(--error) 8%, var(--surface));
    border-color: var(--error-border);
    color: var(--error);
  }

  .ser-page__banner-detail {
    color: inherit;
    opacity: 0.85;
  }

  .ser-page__body {
    display: grid;
    grid-template-columns: 17.5rem minmax(0, 1fr);
    gap: 0.75rem;
    align-items: start;
  }

  @media (max-width: 50rem) {
    .ser-page__body {
      grid-template-columns: minmax(0, 1fr);
    }
  }

  .ser-page__skeleton {
    display: grid;
    grid-template-columns: 17.5rem minmax(0, 1fr);
    gap: 0.75rem;
  }

  .ser-page__skeleton-rail,
  .ser-page__skeleton-lanes {
    display: grid;
    gap: 0.5rem;
    align-content: flex-start;
  }

  .ser-page__skeleton-row {
    height: 3.5rem;
  }

  .ser-page__skeleton-lanes {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ser-page__skeleton-lane {
    height: 24rem;
  }

  .ser-page__error {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 2.5rem 2rem;
    text-align: center;
    display: grid;
    gap: 0.5rem;
    justify-items: center;
  }

  .ser-page__error h2 {
    margin: 0;
    font-size: 1rem;
  }

  .ser-page__error p {
    margin: 0;
    font-size: 0.8125rem;
    color: var(--text-secondary);
    max-width: 32rem;
  }
</style>
