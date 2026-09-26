<script lang="ts">
  import { page } from "$app/stores";
  import { onDestroy, untrack } from "svelte";
  import { goto } from "$app/navigation";
  import { createCalyphantApi } from "$lib/api";
  import type { ConnectionResponse, MigrationSeriesResponse } from "$lib/api/types";
  import { readAccessToken } from "$lib/utils/auth-cookies";
  import { createMigrationEventRefreshDispatcher } from "$lib/stores/migrations/event-refresh-dispatcher.svelte";
  import {
    createMigrationSeriesState,
    createSeriesFetchersFromApi,
  } from "$lib/stores/migrations/series-state.svelte";
  import { createSeriesTreeCanvasState } from "$lib/stores/migrations/series-tree-canvas-state.svelte";
  import { toSeriesTreeViewModel } from "$lib/domain/migrations/series-tree-view-model";
  import { schemaEpoch } from "$lib/stores/schema-epoch.svelte";
  import MigrationSeriesCreateModal from "$lib/components/migrations/MigrationSeriesCreateModal.svelte";
  import MigrationSeriesEditModal from "$lib/components/migrations/MigrationSeriesEditModal.svelte";
  import MigrationSeriesActivateModal from "$lib/components/migrations/MigrationSeriesActivateModal.svelte";
  import MigrationSeriesArchiveModal from "$lib/components/migrations/MigrationSeriesArchiveModal.svelte";
  import MigrationSeriesRestoreModal from "$lib/components/migrations/MigrationSeriesRestoreModal.svelte";
  import MigrationSeriesComparePanel from "$lib/components/migrations/MigrationSeriesComparePanel.svelte";
  import MigrationSeriesRebaseModal from "$lib/components/migrations/MigrationSeriesRebaseModal.svelte";
  import MigrationSeriesMergeModal from "$lib/components/migrations/MigrationSeriesMergeModal.svelte";
  import MigrationSimulationPreviewPanel from "$lib/components/migrations/MigrationSimulationPreviewPanel.svelte";
  import SeriesTreeCanvas from "$lib/components/migrations/series-tree/SeriesTreeCanvas.svelte";
  import SeriesNodePopover from "$lib/components/migrations/series-tree/SeriesNodePopover.svelte";
  import {
    hasSeriesActionRole,
    type SeriesActionDescriptor,
    type SeriesActionId,
    type SeriesViewerRole,
  } from "$lib/components/migrations/series-tree/series-actions";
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

  // Canvas-only view state (viewport, filters, hover) — kept out of
  // seriesState because it's per-viewer ephemera the tree state doesn't
  // need to know about. Persisted per-connection in sessionStorage so
  // pan/zoom/filter survive route re-mounts within a tab.
  const canvasState = createSeriesTreeCanvasState({ connectionId: initialConnId });

  onDestroy(() => {
    canvasState.dispose();
    seriesState.dispose();
    dispatcher.dispose();
  });

  // ── ?series= deep link ────────────────────────────────────────────────
  // URL is the source of truth: an inbound `?series=<id>` selects that
  // series; when the user selects another node via the canvas we push the
  // new value with replaceState (no history entry per pan through the tree).
  $effect(() => {
    const wanted = $page.url.searchParams.get("series");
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
    const currentParam = $page.url.searchParams.get("series");
    if (selected === currentParam) return;
    untrack(() => {
      const url = new URL($page.url);
      if (selected) url.searchParams.set("series", selected);
      else url.searchParams.delete("series");
      // `replaceState: true` so back-button walks pages, not selections;
      // `noScroll` so opening the detail aside doesn't jump to the top.
      void goto(url, { replaceState: true, noScroll: true, keepFocus: true });
    });
  });

  // Schema-epoch invalidation of the canvas viewport (plan § 6.3). An
  // apply/rollback bumps schemaEpoch for the connection; the tree shape
  // has likely shifted, so the saved viewport isn't meaningful any more.
  // Reset it and let the auto-fit path re-fit on the next stable bounds.
  // The first reading of `dirtyFor` happens after mount, so we compare
  // against the initial value to skip the mount fire.
  const initialSchemaEpoch = schemaEpoch.dirtyFor(initialConnId);
  let seenSchemaEpoch = initialSchemaEpoch;
  $effect(() => {
    const current = schemaEpoch.dirtyFor(connId);
    if (current === seenSchemaEpoch) return;
    seenSchemaEpoch = current;
    untrack(() => canvasState.resetViewportForSchemaChange());
  });

  // Tree endpoint is the sole source of truth for what the canvas draws
  // (per migrations-frontend-guide.md §6.2 — the canvas needs
  // conflict_edges + merged_into_* the list endpoint doesn't carry). The
  // list endpoint stays subscribed for the compare-targets selector,
  // active-id fallback on cold load, and modal-success splices; it does
  // not feed the canvas.
  const listData = $derived(
    seriesState.snapshot.list.status === "loaded" ? seriesState.snapshot.list.data : []
  );
  const treeData = $derived(
    seriesState.snapshot.tree.status === "loaded" ? seriesState.snapshot.tree.data : null
  );

  // Empty view model used while the tree fetch has not returned data yet
  // (initial load errored, or the tree is still loading and the store's
  // skeleton path is showing). The canvas still mounts on this so its
  // error / empty overlays can render — no separate error surface at the
  // page level.
  const EMPTY_TREE_VM = toSeriesTreeViewModel({
    items: [],
    total: 0,
    limit: 0,
    offset: 0,
    active_series_id: null,
    conflict_edges: [],
    contract: "migration_series_tree.v1",
  });

  // View model — pure derivation from the tree response. Identity is the
  // canvas layout's memo key, so this being derived once at the page is
  // load-bearing (the canvas relies on it not being rebuilt per event).
  const treeVm = $derived(treeData ? toSeriesTreeViewModel(treeData) : EMPTY_TREE_VM);

  // Prefer the tree endpoint's authoritative active id; fall back to the list
  // rows' `is_active` flag on cold load only, so the "Active" pill on the
  // detail aside doesn't flicker off during a background refresh.
  const activeSeriesId = $derived(
    treeData?.active_series_id ?? listData.find((s) => s.is_active)?.id ?? null
  );

  const selectedDetail = $derived(
    seriesState.snapshot.selected.status === "loaded" ? seriesState.snapshot.selected.data : null
  );

  // Only surface the tree error inline when the VM is empty; otherwise
  // the anomaly banner + tree body carry the message quieter.
  const treeError = $derived.by(() => {
    const treeStatus = seriesState.snapshot.tree;
    if (treeStatus.status !== "error") return null;
    if (treeVm.seriesCount > 0) return null;
    return {
      message: treeStatus.message,
      onRetry: () => seriesState.refresh(),
    };
  });

  // Migration-per-node selection layers on top of the existing series
  // selection. `?migration=<id>` deep-links to a specific node so a
  // link from the timeline round-trips.
  const selectedMigrationIdParam = $derived($page.url.searchParams.get("migration"));
  let selectedMigrationId = $state<string | null>(null);
  $effect(() => {
    const wanted = selectedMigrationIdParam;
    untrack(() => {
      if (wanted !== selectedMigrationId) selectedMigrationId = wanted;
    });
  });
  $effect(() => {
    const current = selectedMigrationId;
    const param = selectedMigrationIdParam;
    if (current === param) return;
    untrack(() => {
      const url = new URL($page.url);
      if (current) url.searchParams.set("migration", current);
      else url.searchParams.delete("migration");
      void goto(url, { replaceState: true, noScroll: true, keepFocus: true });
    });
  });

  function selectMigrationOnCanvas(id: string | null): void {
    selectedMigrationId = id;
  }

  function isSelectableWrite(row: MigrationSeriesResponse): boolean {
    // Archived / merged / abandoned block downstream writes per § 4.1.4
    // "archived branches read-only".
    return row.status === "active";
  }

  const isReadOnlyConnection = $derived(conn?.capabilities?.privileges?.is_read_only === true);
  const lock = $derived(seriesState.snapshot.operationLock);

  // Mirrors the timeline row's hardcoded "admin" default with the same
  // comment (see timeline +page.svelte:49) — the connection layout doesn't
  // yet expose a per-connection viewer role for this workspace (queued for
  // the layout & navigation task, todo #44). Modals + server enforcement
  // still re-check, so this only decides visibility in the popover.
  const viewerRole: SeriesViewerRole = "admin";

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
    // Both sides moved; splice the authoritative rows in so the tree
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
    // the user could reasonably compare against.
    listData.filter((s) => s.id !== seriesState.snapshot.selectedSeriesId)
  );

  // ── Node popover action descriptors + dispatcher ─────────────────────
  // Gating lives here (not in the popover) so the same rules the timeline
  // row menu uses can be reused for the popover, and so the popover stays
  // a pure paint component. `visible: false` hides an action outright;
  // `disabled + reason` keeps it in the row with a tooltip.

  function buildPopoverActions(series: MigrationSeriesResponse): SeriesActionDescriptor[] {
    const readOnly = !isSelectableWrite(series);
    const genericGate = isReadOnlyConnection
      ? "Read-only connection."
      : lock.locked
        ? "A series operation is in progress."
        : null;
    const seriesReadOnly = readOnly ? `Series is ${series.status}.` : null;
    const raw: SeriesActionDescriptor[] = [
      {
        id: "compare",
        label: comparePanelOpen ? "Hide compare" : "Compare",
        visible: true,
        disabled: false,
        disabledReason: null,
        primary: !comparePanelOpen,
      },
      {
        id: "activate",
        label: "Activate",
        visible: !series.is_active,
        disabled: Boolean(genericGate || seriesReadOnly),
        disabledReason: genericGate ?? seriesReadOnly,
      },
      {
        id: "edit",
        label: "Edit",
        visible: true,
        disabled: Boolean(genericGate),
        disabledReason: genericGate,
      },
      {
        id: "archive",
        label: "Archive",
        visible: series.status !== "archived" && !series.is_active,
        disabled: Boolean(genericGate || seriesReadOnly),
        disabledReason: genericGate ?? seriesReadOnly,
      },
      {
        id: "restore",
        label: "Restore",
        visible: series.status === "archived",
        disabled: Boolean(genericGate),
        disabledReason: genericGate,
      },
      {
        id: "rebase",
        label: "Rebase…",
        // Rebase/merge are entered through the compare panel per surface map
        // § 4.2.5; opening compare surfaces them naturally, so hiding them
        // here keeps the popover from duplicating the compare panel's own
        // "Rebase" / "Merge" buttons.
        visible: false,
        disabled: true,
        disabledReason: "Open Compare, pick a target, then use its Rebase button.",
      },
      {
        id: "merge",
        label: "Merge…",
        visible: false,
        disabled: true,
        disabledReason: "Open Compare, pick a target, then use its Merge button.",
      },
      {
        id: "open_timeline",
        label: "Open timeline",
        visible: true,
        disabled: false,
        disabledReason: null,
      },
      {
        id: "copy_id",
        label: "Copy series id",
        visible: true,
        disabled: false,
        disabledReason: null,
      },
    ];
    // Role gate (plan § 6.4): hide actions the viewer's role can't invoke —
    // mirrors the timeline-row rule that "insufficient role hides actions
    // the role cannot invoke". Only surface visibility is affected here;
    // the modals + server re-check role on submit.
    return raw.map((a) => (hasSeriesActionRole(a.id, viewerRole) ? a : { ...a, visible: false }));
  }

  const popoverActions = $derived(selectedDetail ? buildPopoverActions(selectedDetail) : []);

  function dispatchAction(id: SeriesActionId): void {
    if (!selectedDetail) return;
    switch (id) {
      case "edit":
        editModalTarget = selectedDetail;
        return;
      case "activate":
        activateModalTarget = selectedDetail;
        return;
      case "archive":
        archiveModalTarget = selectedDetail;
        return;
      case "restore":
        restoreModalTarget = selectedDetail;
        return;
      case "compare":
        comparePanelOpen = !comparePanelOpen;
        return;
      case "open_timeline":
        // Navigate to the timeline pre-filtered to this series. The timeline
        // page's client-side series filter reads `?series=<id>` today, so
        // the same param name deep-links across surfaces.
        void goto(`${timelineHref}?series=${selectedDetail.id}`);
        return;
      case "copy_id":
        void navigator.clipboard.writeText(selectedDetail.id).catch(() => {
          // Clipboard failures are silent — nothing the user can act on
          // that a browser-level permission prompt wouldn't already surface.
        });
        return;
      case "rebase":
      case "merge":
        // Currently hidden in popoverActions; kept in the switch so future
        // popover-driven entry (once the compare-panel flow is optional)
        // has a wire path.
        comparePanelOpen = true;
        return;
    }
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

  <div class="ser-page__body">
    <section class="ser-page__canvas" aria-label="Series tree">
      {#if seriesState.snapshot.loading}
        <div class="ser-page__skeleton" role="status" aria-label="Loading series tree">
          <div class="ser-page__skeleton-canvas" aria-hidden="true">
            <div class="ser-page__skeleton-node ser-page__skeleton-node--root"></div>
            <div class="ser-page__skeleton-node ser-page__skeleton-node--l1a"></div>
            <div class="ser-page__skeleton-node ser-page__skeleton-node--l1b"></div>
            <div class="ser-page__skeleton-node ser-page__skeleton-node--l2"></div>
          </div>
        </div>
      {:else}
        <SeriesTreeCanvas
          vm={treeVm}
          {selectedMigrationId}
          selectedSeriesId={seriesState.snapshot.selectedSeriesId}
          {canvasState}
          error={treeError}
          onCreateSeries={isReadOnlyConnection || lock.locked
            ? null
            : () => (createModalOpen = true)}
          onSelectMigration={selectMigrationOnCanvas}
          onSelectLane={(id) => seriesState.selectSeries(id)}
          onOpenMigration={(id) => {
            selectMigrationOnCanvas(id);
            void goto(`${timelineHref}?migration=${id}`);
          }}
          onOpenActions={() => {
            // `.` / Enter shortcut: if compare is closed, open it so the
            // popover's primary action pulses to the affordance the user
            // is likeliest to want next. Otherwise no-op — the popover is
            // already showing every action.
            if (selectedDetail && !comparePanelOpen) comparePanelOpen = true;
          }}
        >
          {#snippet popover({ anchor, containerSize })}
            {#if selectedDetail}
              <SeriesNodePopover
                {anchor}
                {containerSize}
                series={selectedDetail}
                isActive={selectedDetail.id === activeSeriesId}
                actions={popoverActions}
                onAction={dispatchAction}
                onClose={() => seriesState.selectSeries(null)}
              />
            {:else if seriesState.snapshot.selected.status === "loading"}
              {@const stubLane = treeVm.lanes.find(
                (l) => l.seriesId === seriesState.snapshot.selectedSeriesId
              )}
              {#if stubLane}
                <SeriesNodePopover
                  {anchor}
                  {containerSize}
                  series={stubLane.raw}
                  isActive={stubLane.seriesId === activeSeriesId}
                  loading
                  actions={[]}
                  onAction={() => {}}
                  onClose={() => seriesState.selectSeries(null)}
                />
              {/if}
            {:else if seriesState.snapshot.selected.status === "error"}
              {@const stub = treeVm.lanes.find(
                (l) => l.seriesId === seriesState.snapshot.selectedSeriesId
              )?.raw ?? null}
              {#if stub}
                <SeriesNodePopover
                  {anchor}
                  {containerSize}
                  series={stub}
                  isActive={stub.id === activeSeriesId}
                  errorMessage={seriesState.snapshot.selected.message}
                  actions={[]}
                  onAction={() => {}}
                  onClose={() => seriesState.selectSeries(null)}
                />
              {/if}
            {/if}
          {/snippet}
        </SeriesTreeCanvas>
      {/if}
    </section>

    {#if seriesState.snapshot.selectedSeriesId && selectedDetail && (comparePanelOpen || seriesState.snapshot.selected.status === "loaded")}
      {@const readOnly = !isSelectableWrite(selectedDetail)}
      <aside class="ser-page__detail" aria-label="Series panels">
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

  .ser-page__canvas {
    min-width: 0;
    display: grid;
  }

  /* Skeleton mirrors the canvas frame + dot grid so the swap to real
     content doesn't shift the surface. Placeholder rects sit in canonical
     "root + two branches + one grandchild" positions — the layout the tidy
     tree usually resolves to — so the reveal feels continuous. */
  .ser-page__skeleton {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.5rem;
    min-height: 480px;
    display: grid;
  }

  .ser-page__skeleton-canvas {
    position: relative;
    border-radius: 8px;
    background: var(--bg);
    background-image: radial-gradient(
      color-mix(in oklab, var(--text-muted) 12%, transparent) 1px,
      transparent 1px
    );
    background-size: 24px 24px;
    min-height: 400px;
    overflow: hidden;
  }

  .ser-page__skeleton-node {
    position: absolute;
    width: 160px;
    height: 64px;
    border-radius: 10px;
    background: linear-gradient(
      90deg,
      var(--surface-subtle) 0%,
      var(--border) 50%,
      var(--surface-subtle) 100%
    );
    background-size: 200% 100%;
    animation: skeleton-shimmer 1.4s infinite;
  }

  .ser-page__skeleton-node--root {
    top: 32px;
    left: 50%;
    transform: translateX(-50%);
  }
  .ser-page__skeleton-node--l1a {
    top: 160px;
    left: calc(50% - 220px);
    transform: translateX(-50%);
  }
  .ser-page__skeleton-node--l1b {
    top: 160px;
    left: calc(50% + 60px);
  }
  .ser-page__skeleton-node--l2 {
    top: 280px;
    left: calc(50% - 220px);
    transform: translateX(-50%);
  }

  @keyframes skeleton-shimmer {
    0% {
      background-position: 200% 0;
    }
    100% {
      background-position: -200% 0;
    }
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

  @media (prefers-reduced-motion: reduce) {
    .ser-page__skeleton-node {
      animation: none;
    }
  }
</style>
