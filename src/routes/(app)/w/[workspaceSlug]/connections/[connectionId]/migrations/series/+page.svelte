<script lang="ts">
  import { page } from "$app/stores";
  import { onDestroy } from "svelte";
  import { createCalyphantApi } from "$lib/api";
  import type {
    ConnectionResponse,
    MigrationSeriesResponse,
    MigrationSeriesStatus,
  } from "$lib/api/types";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { createMigrationEventRefreshDispatcher } from "$lib/stores/migrations/event-refresh-dispatcher.svelte";
  import {
    createMigrationSeriesState,
    createSeriesFetchersFromApi,
  } from "$lib/stores/migrations/series-state.svelte";
  import MigrationSeriesCreateModal from "$lib/components/migrations/MigrationSeriesCreateModal.svelte";
  import MigrationSeriesEditModal from "$lib/components/migrations/MigrationSeriesEditModal.svelte";
  import MigrationSeriesActivateModal from "$lib/components/migrations/MigrationSeriesActivateModal.svelte";
  import MigrationSeriesArchiveModal from "$lib/components/migrations/MigrationSeriesArchiveModal.svelte";
  import MigrationSeriesRestoreModal from "$lib/components/migrations/MigrationSeriesRestoreModal.svelte";
  import MigrationSeriesComparePanel from "$lib/components/migrations/MigrationSeriesComparePanel.svelte";
  import MigrationSeriesRebaseModal from "$lib/components/migrations/MigrationSeriesRebaseModal.svelte";
  import MigrationSeriesMergeModal from "$lib/components/migrations/MigrationSeriesMergeModal.svelte";
  import MigrationSimulationPreviewPanel from "$lib/components/migrations/MigrationSimulationPreviewPanel.svelte";
  import type { MigrationSeriesCompareResponse } from "$lib/api/types";

  const api = createCalyphantApi({
    getAccessToken: () => readAccessToken(),
  });

  const conn = $derived($page.data?.connection as ConnectionResponse | undefined);
  const connId = $derived($page.data?.connectionId as string);
  const slug = $derived($page.data?.workspaceSlug as string);
  const timelineHref = $derived(`/w/${slug}/connections/${connId}/migrations`);

  // svelte-ignore state_referenced_locally
  const initialConnId = connId;

  const dispatcher = createMigrationEventRefreshDispatcher();
  const seriesState = createMigrationSeriesState({
    connectionId: initialConnId,
    fetchers: createSeriesFetchersFromApi(api.engine.migrations),
    eventDispatcher: dispatcher,
  });

  onDestroy(() => {
    seriesState.dispose();
    dispatcher.dispose();
  });

  // View mode toggle — the surface map calls for "branch tree + list toggle"
  // (§ 4.1.4). Both views read from the same state module; only the projection
  // differs, so a mode flip is instant.
  type ViewMode = "tree" | "list";
  let viewMode: ViewMode = $state("tree");

  const listData = $derived(
    seriesState.snapshot.list.status === "loaded" ? seriesState.snapshot.list.data : []
  );
  const treeData = $derived(
    seriesState.snapshot.tree.status === "loaded" ? seriesState.snapshot.tree.data : null
  );

  // Prefer the tree endpoint's authoritative active id; fall back to the list
  // rows' `is_active` flag when the tree is still loading, so the "Active"
  // pill doesn't flicker off during a background refresh.
  const activeSeriesId = $derived(
    treeData?.active_series_id ?? listData.find((s) => s.is_active)?.id ?? null
  );

  const selectedDetail = $derived(
    seriesState.snapshot.selected.status === "loaded" ? seriesState.snapshot.selected.data : null
  );

  // Sort: active first, then other active-status series alphabetically, then
  // archived/merged/abandoned at the bottom — matches the selector ordering
  // so the two surfaces read the same way.
  function sortedForList(rows: MigrationSeriesResponse[]): MigrationSeriesResponse[] {
    const copy = [...rows];
    copy.sort((a, b) => {
      const aActive = a.id === activeSeriesId ? 0 : 1;
      const bActive = b.id === activeSeriesId ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      const aRank = statusRank(a.status);
      const bRank = statusRank(b.status);
      if (aRank !== bRank) return aRank - bRank;
      return a.name.localeCompare(b.name);
    });
    return copy;
  }

  function statusRank(status: MigrationSeriesStatus): number {
    if (status === "active") return 0;
    if (status === "merged") return 1;
    if (status === "archived") return 2;
    return 3;
  }

  const sortedList = $derived(sortedForList(listData));

  // Tree grouping: parent series (base_migration_id null) render at the top;
  // children nest under the parent whose head_migration matches their base.
  // The backend doesn't expose an explicit parent-series id today, so we
  // derive it from the base_migration linkage — every migration knows its
  // series, so a child's base_migration_id maps back to a series id.
  interface TreeNode {
    series: MigrationSeriesResponse;
    children: TreeNode[];
  }

  function buildTree(rows: MigrationSeriesResponse[]): TreeNode[] {
    // Local lookup for pure tree assembly — no reactive consumers.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const bySeries = new Map<string, MigrationSeriesResponse>();
    for (const row of rows) bySeries.set(row.id, row);

    // migration_id → owning series_id. Head + tail cover the common cases;
    // anything else falls into the "roots" bucket which is the desired
    // conservative behavior (show under root rather than hide it).
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const migrationOwner = new Map<string, string>();
    for (const row of rows) {
      if (row.head_migration) migrationOwner.set(row.head_migration.id, row.id);
      if (row.tail_migration) migrationOwner.set(row.tail_migration.id, row.id);
    }

    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const nodes = new Map<string, TreeNode>();
    for (const row of rows) nodes.set(row.id, { series: row, children: [] });

    const roots: TreeNode[] = [];
    for (const row of rows) {
      const parentSeriesId = row.base_migration_id
        ? (migrationOwner.get(row.base_migration_id) ?? null)
        : null;
      const node = nodes.get(row.id);
      if (!node) continue;
      if (parentSeriesId && parentSeriesId !== row.id) {
        nodes.get(parentSeriesId)?.children.push(node);
      } else {
        roots.push(node);
      }
    }

    const sortNode = (n: TreeNode) => {
      n.children = sortedForList(n.children.map((c) => c.series))
        .map((s) => nodes.get(s.id))
        .filter((x): x is TreeNode => Boolean(x));
      for (const c of n.children) sortNode(c);
    };
    const rootsSorted = sortedForList(roots.map((r) => r.series))
      .map((s) => nodes.get(s.id))
      .filter((x): x is TreeNode => Boolean(x));
    for (const r of rootsSorted) sortNode(r);
    return rootsSorted;
  }

  const treeRoots = $derived(buildTree(listData));

  function statusLabel(status: MigrationSeriesStatus): string {
    return status.charAt(0).toUpperCase() + status.slice(1);
  }

  function isSelectableWrite(row: MigrationSeriesResponse): boolean {
    // Archived / merged / abandoned block downstream writes per § 4.1.4
    // "archived branches read-only".
    return row.status === "active";
  }

  const isReadOnlyConnection = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const lock = $derived(seriesState.snapshot.operationLock);

  // Modal state — each modal target holds the series it operates on (or true
  // for create). Kept off the state module because it belongs to the page's
  // interaction cycle, not to the loaded series graph.
  let createModalOpen = $state(false);
  let editModalTarget: MigrationSeriesResponse | null = $state(null);
  let activateModalTarget: MigrationSeriesResponse | null = $state(null);
  let archiveModalTarget: MigrationSeriesResponse | null = $state(null);
  let restoreModalTarget: MigrationSeriesResponse | null = $state(null);
  let comparePanelOpen = $state(false);
  // Rebase and merge share their entry through the compare panel — both need
  // the target series AND the compare snapshot the reviewer looked at, so the
  // page hands both to the modal in one payload.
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
    // The dispatcher will fan out `series_activated` to the timeline filter
    // and save-change selector; a defensive local refresh belt-and-braces it
    // in case the event stream is late.
    seriesState.refresh();
  }

  function handleRebaseMergeSuccess(data: {
    source_series: MigrationSeriesResponse;
    target_series: MigrationSeriesResponse;
  }): void {
    // Both sides moved; splice the authoritative rows in so the tree/list
    // reprojects without waiting for the event fan-out.
    seriesState.replaceSeries(data.source_series);
    seriesState.replaceSeries(data.target_series);
    rebaseModalTarget = null;
    mergeModalTarget = null;
    seriesState.refresh();
  }

  const compareEntry = $derived(seriesState.currentCompare());
  const compareTargets = $derived(
    // Compare source is the selected series; targets are every other series
    // the user could reasonably compare against — active branches first.
    listData.filter((s) => s.id !== seriesState.snapshot.selectedSeriesId)
  );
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
        <div class="ser-page__view-toggle" role="tablist" aria-label="View mode">
          <button
            type="button"
            role="tab"
            class="ser-page__view-btn"
            class:ser-page__view-btn--active={viewMode === "tree"}
            aria-selected={viewMode === "tree"}
            onclick={() => (viewMode = "tree")}
          >
            Tree
          </button>
          <button
            type="button"
            role="tab"
            class="ser-page__view-btn"
            class:ser-page__view-btn--active={viewMode === "list"}
            aria-selected={viewMode === "list"}
            onclick={() => (viewMode = "list")}
          >
            List
          </button>
        </div>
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

  <div class="ser-page__body">
    <section class="ser-page__list" aria-label="Series {viewMode}">
      {#if seriesState.snapshot.loading}
        <div class="ser-page__skeleton" aria-hidden="true">
          {#each Array(4) as _, i (i)}
            <div class="ser-page__skeleton-row"></div>
          {/each}
        </div>
      {:else if listData.length === 0}
        <div class="ser-page__empty">
          <h2>No series yet</h2>
          <p>Every connection starts with an implicit main branch. Create a series to fan out.</p>
        </div>
      {:else if viewMode === "list"}
        <ul class="ser-page__rows">
          {#each sortedList as row (row.id)}
            {@const isSelected = seriesState.snapshot.selectedSeriesId === row.id}
            {@const isActive = row.id === activeSeriesId}
            {@const readOnly = !isSelectableWrite(row)}
            <li
              class="ser-page__row"
              class:ser-page__row--selected={isSelected}
              class:ser-page__row--readonly={readOnly}
            >
              <button
                type="button"
                class="ser-page__row-open"
                onclick={() => seriesState.selectSeries(row.id)}
              >
                <span class="ser-page__row-name">{row.name}</span>
                {#if isActive}
                  <span class="ser-page__pill ser-page__pill--active">Active</span>
                {/if}
                <span class="ser-page__pill" data-status={row.status}>
                  {statusLabel(row.status)}
                </span>
                {#if row.retention_hold}
                  <span class="ser-page__pill ser-page__pill--hold">Retention hold</span>
                {/if}
                <span class="ser-page__row-counts">
                  <span title="Pending migrations">{row.pending_count} pending</span>
                  <span class="ser-page__row-count-sep">·</span>
                  <span title="Applied migrations">{row.applied_count} applied</span>
                  {#if row.failed_count > 0}
                    <span class="ser-page__row-count-sep">·</span>
                    <span class="ser-page__row-count-failed" title="Failed migrations">
                      {row.failed_count} failed
                    </span>
                  {/if}
                </span>
              </button>
              {#if row.description}
                <p class="ser-page__row-desc">{row.description}</p>
              {/if}
            </li>
          {/each}
        </ul>
      {:else}
        <ul class="ser-page__tree">
          {#each treeRoots as node (node.series.id)}
            {@render TreeBranch(node, 0)}
          {/each}
        </ul>
      {/if}
    </section>

    {#if seriesState.snapshot.selectedSeriesId}
      <aside class="ser-page__detail" aria-label="Series detail">
        <button
          type="button"
          class="ser-page__detail-close"
          onclick={() => seriesState.selectSeries(null)}
          aria-label="Close series detail"
        >
          Close
        </button>
        {#if seriesState.snapshot.selected.status === "loading"}
          <p class="ser-page__detail-status">Loading series…</p>
        {:else if seriesState.snapshot.selected.status === "error"}
          <p class="ser-page__detail-status ser-page__detail-status--error">
            {seriesState.snapshot.selected.message}
          </p>
        {:else if selectedDetail}
          {@const readOnly = !isSelectableWrite(selectedDetail)}
          <div class="ser-page__detail-body">
            <div class="ser-page__detail-head">
              <h2>{selectedDetail.name}</h2>
              <span class="ser-page__pill" data-status={selectedDetail.status}>
                {statusLabel(selectedDetail.status)}
              </span>
              {#if selectedDetail.id === activeSeriesId}
                <span class="ser-page__pill ser-page__pill--active">Active</span>
              {/if}
            </div>
            {#if selectedDetail.description}
              <p class="ser-page__detail-desc">{selectedDetail.description}</p>
            {/if}
            <dl class="ser-page__detail-stats">
              <div>
                <dt>Pending</dt>
                <dd>{selectedDetail.pending_count}</dd>
              </div>
              <div>
                <dt>Applied</dt>
                <dd>{selectedDetail.applied_count}</dd>
              </div>
              <div>
                <dt>Failed</dt>
                <dd>{selectedDetail.failed_count}</dd>
              </div>
              <div>
                <dt>Migrations</dt>
                <dd>{selectedDetail.migrations.length}</dd>
              </div>
            </dl>
            <div class="ser-page__detail-actions" role="group" aria-label="Series actions">
              <button
                type="button"
                class="ser-page__action"
                disabled={isReadOnlyConnection || lock.locked}
                onclick={() => (editModalTarget = selectedDetail)}
              >
                Edit
              </button>
              <button
                type="button"
                class="ser-page__action"
                disabled={readOnly ||
                  isReadOnlyConnection ||
                  lock.locked ||
                  selectedDetail.is_active}
                title={selectedDetail.is_active ? "Series is already active." : undefined}
                onclick={() => (activateModalTarget = selectedDetail)}
              >
                Activate
              </button>
              <button
                type="button"
                class="ser-page__action"
                onclick={() => (comparePanelOpen = !comparePanelOpen)}
              >
                {comparePanelOpen ? "Hide compare" : "Compare"}
              </button>
              {#if selectedDetail.status === "archived"}
                <button
                  type="button"
                  class="ser-page__action"
                  disabled={isReadOnlyConnection || lock.locked}
                  onclick={() => (restoreModalTarget = selectedDetail)}
                >
                  Restore
                </button>
              {:else if !selectedDetail.is_active}
                <button
                  type="button"
                  class="ser-page__action"
                  disabled={readOnly || isReadOnlyConnection || lock.locked}
                  onclick={() => (archiveModalTarget = selectedDetail)}
                >
                  Archive
                </button>
              {/if}
            </div>
            {#if comparePanelOpen}
              <MigrationSeriesComparePanel
                sourceSeries={selectedDetail}
                availableTargets={compareTargets}
                entry={compareEntry}
                targetSeriesId={seriesState.snapshot.compareTargetId}
                operationLocked={lock.locked}
                readOnly={readOnly || isReadOnlyConnection}
                onSelectTarget={(id) => seriesState.setCompareTarget(id)}
                onRefresh={() =>
                  seriesState.setCompareTarget(seriesState.snapshot.compareTargetId, {
                    force: true,
                  })}
                onRebase={(target, compare) => (rebaseModalTarget = { target, compare })}
                onMerge={(target, compare) => (mergeModalTarget = { target, compare })}
                onClose={() => (comparePanelOpen = false)}
              />
            {/if}

            <MigrationSimulationPreviewPanel
              connectionId={connId}
              series={selectedDetail}
              fetch={async (id, seriesId, body, signal) => {
                const result = await api.engine.migrations.simulateSeries(id, seriesId, body);
                if (signal.aborted) throw new DOMException("aborted", "AbortError");
                return result;
              }}
            />
          </div>
        {/if}
      </aside>
    {/if}
  </div>
</div>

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

{#snippet TreeBranch(node: TreeNode, depth: number)}
  {@const isSelected = seriesState.snapshot.selectedSeriesId === node.series.id}
  {@const isActive = node.series.id === activeSeriesId}
  {@const readOnly = !isSelectableWrite(node.series)}
  <li
    class="ser-page__tree-node"
    class:ser-page__tree-node--selected={isSelected}
    class:ser-page__tree-node--readonly={readOnly}
    style="--depth: {depth}"
  >
    <button
      type="button"
      class="ser-page__tree-btn"
      onclick={() => seriesState.selectSeries(node.series.id)}
    >
      <span class="ser-page__tree-glyph" aria-hidden="true">{depth === 0 ? "◆" : "├─"}</span>
      <span class="ser-page__row-name">{node.series.name}</span>
      {#if isActive}
        <span class="ser-page__pill ser-page__pill--active">Active</span>
      {/if}
      <span class="ser-page__pill" data-status={node.series.status}>
        {statusLabel(node.series.status)}
      </span>
      <span class="ser-page__row-counts">
        <span>{node.series.pending_count} pending</span>
        <span class="ser-page__row-count-sep">·</span>
        <span>{node.series.applied_count} applied</span>
      </span>
    </button>
    {#if node.children.length > 0}
      <ul class="ser-page__tree-children">
        {#each node.children as child (child.series.id)}
          {@render TreeBranch(child, depth + 1)}
        {/each}
      </ul>
    {/if}
  </li>
{/snippet}

<style>
  .ser-page {
    display: grid;
    gap: 1rem;
    padding: 1.25rem 1.5rem 2rem;
    max-width: 1200px;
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

  .ser-page__view-toggle {
    display: inline-flex;
    padding: 2px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 8px;
  }

  .ser-page__view-btn {
    background: transparent;
    border: none;
    color: var(--text-muted);
    padding: 4px 10px;
    font-size: 0.75rem;
    cursor: pointer;
    border-radius: 6px;
  }

  .ser-page__view-btn--active {
    background: var(--surface);
    color: var(--text-primary);
    box-shadow: 0 1px 0 rgba(0, 0, 0, 0.05);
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
    border-color: var(--error);
    color: var(--error);
  }

  .ser-page__banner-detail {
    color: inherit;
    opacity: 0.85;
  }

  .ser-page__body {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }

  @media (min-width: 960px) {
    .ser-page__body:has(.ser-page__detail) {
      grid-template-columns: minmax(0, 1fr) minmax(320px, 380px);
    }
  }

  .ser-page__list {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.5rem;
    min-width: 0;
  }

  .ser-page__skeleton {
    display: grid;
    gap: 0.375rem;
    padding: 0.25rem;
  }

  .ser-page__skeleton-row {
    height: 44px;
    border-radius: 6px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: skeleton-shimmer 1.4s infinite;
  }

  @keyframes skeleton-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
  }

  .ser-page__empty {
    padding: 2rem;
    text-align: center;
    color: var(--text-secondary);
  }

  .ser-page__empty h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
    color: var(--text-primary);
  }

  .ser-page__rows {
    list-style: none;
    padding: 0;
    margin: 0;
    display: grid;
    gap: 0.25rem;
  }

  .ser-page__row {
    display: grid;
    gap: 0.25rem;
    padding: 0.375rem 0.5rem;
    border-radius: 6px;
    border: 1px solid transparent;
  }

  .ser-page__row:hover,
  .ser-page__row--selected {
    background: var(--surface-subtle);
    border-color: var(--border);
  }

  .ser-page__row--readonly .ser-page__row-name {
    color: var(--text-muted);
  }

  .ser-page__row-open {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: none;
    border: none;
    text-align: left;
    padding: 0.25rem;
    cursor: pointer;
    color: inherit;
    font: inherit;
    min-width: 0;
    flex-wrap: wrap;
  }

  .ser-page__row-name {
    font-weight: 600;
    color: var(--text-primary);
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ser-page__row-counts {
    margin-left: auto;
    display: inline-flex;
    align-items: center;
    gap: 0.25rem;
    font-size: 0.75rem;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
  }

  .ser-page__row-count-sep {
    opacity: 0.5;
  }

  .ser-page__row-count-failed {
    color: var(--error);
  }

  .ser-page__row-desc {
    margin: 0 0.25rem;
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .ser-page__pill {
    display: inline-flex;
    padding: 2px 8px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.6875rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .ser-page__pill--active {
    color: var(--success);
    border-color: color-mix(in oklab, var(--success) 40%, transparent);
    background: color-mix(in oklab, var(--success) 8%, var(--surface));
  }

  .ser-page__pill--hold {
    color: var(--warning);
    border-color: color-mix(in oklab, var(--warning) 40%, transparent);
  }

  .ser-page__pill[data-status="archived"],
  .ser-page__pill[data-status="merged"],
  .ser-page__pill[data-status="abandoned"] {
    color: var(--text-muted);
  }

  .ser-page__tree {
    list-style: none;
    padding: 0.25rem;
    margin: 0;
  }

  .ser-page__tree-node {
    padding-left: calc(var(--depth, 0) * 0.75rem);
  }

  .ser-page__tree-children {
    list-style: none;
    padding: 0;
    margin: 0;
    border-left: 1px dashed var(--border);
    margin-left: 0.35rem;
  }

  .ser-page__tree-btn {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    background: none;
    border: 1px solid transparent;
    text-align: left;
    padding: 0.25rem 0.5rem;
    width: 100%;
    cursor: pointer;
    color: inherit;
    font: inherit;
    border-radius: 6px;
  }

  .ser-page__tree-btn:hover,
  .ser-page__tree-node--selected > .ser-page__tree-btn {
    background: var(--surface-subtle);
    border-color: var(--border);
  }

  .ser-page__tree-glyph {
    font-family: var(--font-mono);
    font-size: 0.75rem;
    color: var(--text-muted);
    min-width: 1.25rem;
    text-align: center;
  }

  .ser-page__tree-node--readonly .ser-page__row-name {
    color: var(--text-muted);
  }

  .ser-page__detail {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.75rem;
    display: grid;
    gap: 0.5rem;
    align-self: flex-start;
  }

  .ser-page__detail-close {
    justify-self: end;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 2px 8px;
    font-size: 0.75rem;
    border-radius: 6px;
    cursor: pointer;
  }

  .ser-page__detail-status {
    padding: 1rem;
    color: var(--text-secondary);
    font-size: 0.875rem;
    text-align: center;
  }

  .ser-page__detail-status--error {
    color: var(--error);
  }

  .ser-page__detail-head {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .ser-page__detail-head h2 {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
  }

  .ser-page__detail-desc {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.8125rem;
  }

  .ser-page__detail-stats {
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    gap: 0.25rem;
    margin: 0.25rem 0;
  }

  .ser-page__detail-stats > div {
    display: grid;
    gap: 2px;
    padding: 6px 8px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    border-radius: 6px;
  }

  .ser-page__detail-stats dt {
    margin: 0;
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
  }

  .ser-page__detail-stats dd {
    margin: 0;
    font-size: 1rem;
    font-weight: 600;
    color: var(--text-primary);
    font-variant-numeric: tabular-nums;
  }

  .ser-page__detail-actions {
    display: flex;
    gap: 0.25rem;
    flex-wrap: wrap;
  }

  .ser-page__action {
    background: var(--surface);
    border: 1px solid var(--border);
    color: var(--text-secondary);
    padding: 3px 8px;
    border-radius: 6px;
    font-size: 0.75rem;
    cursor: pointer;
  }

  .ser-page__action:hover:not(:disabled) {
    color: var(--text-primary);
    border-color: var(--border-strong);
  }

  .ser-page__action:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
</style>
