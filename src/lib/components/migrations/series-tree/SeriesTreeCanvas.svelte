<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import type { MigrationSeriesStatus } from "#lib/api/types.ts";
  import type { SeriesTreeCanvasState } from "#lib/stores/migrations/series-tree-canvas-state.svelte.ts";
  import type {
    MigrationNodeVM,
    SeriesTreeViewModel,
  } from "#lib/domain/migrations/series-tree-view-model.ts";
  import {
    layoutSeriesTreeLanes,
    type PositionedMigrationNode,
  } from "./lane-layout";
  import {
    firstFocusable,
    indexLanes,
    resolveArrowKey,
    stepFrom,
  } from "./lane-navigation";
  import SeriesTreeLegend from "./SeriesTreeLegend.svelte";
  import SeriesTreeToolbar from "./SeriesTreeToolbar.svelte";
  import SeriesTreeShortcutsHelp from "./SeriesTreeShortcutsHelp.svelte";
  import SeriesTreeAnomalyBanner from "./SeriesTreeAnomalyBanner.svelte";
  import MigrationNode from "./MigrationNode.svelte";
  import SeriesLane from "./SeriesLane.svelte";
  import ChainEdge from "./ChainEdge.svelte";
  import ForkEdge from "./ForkEdge.svelte";
  import MergeArc from "./MergeArc.svelte";
  import ConflictEdge from "./ConflictEdge.svelte";

  /**
   * Migration-per-node canvas. Consumes a `SeriesTreeViewModel` (pure
   * derivation from `GET /series/tree`) and paints the four edge classes
   * from `migrations-frontend-guide.md` §6.2:
   *
   *   1. Chain edges  — inside a lane, per migration.parent_id
   *   2. Fork edges   — series-to-series via base_migration_id
   *   3. Merge arcs   — series-to-series via merged_into_series_id
   *   4. Conflict edges — undirected, severity-weighted
   *
   * Selection is routed through the page (`onSelectMigration` /
   * `onSelectLane`); this component only owns pan / zoom / hover /
   * focus-lane dim / keyboard nav. Layout is a pure function; identity
   * of the returned `PositionedTree` acts as the memo key.
   */
  interface Props {
    vm: SeriesTreeViewModel;
    selectedMigrationId: string | null;
    selectedSeriesId: string | null;
    canvasState: SeriesTreeCanvasState;
    onSelectMigration: (id: string | null) => void;
    onSelectLane: (seriesId: string | null) => void;
    /**
     * Called when the user requests the actions menu (`.` shortcut or the
     * Actions button in the popover). The page hosts the actual menu inside
     * the popover slot; this callback lets a keyboard invocation surface it
     * without an on-screen click.
     */
    onOpenActions?: () => void;
    /**
     * Double-click / Enter on a migration navigates to the timeline
     * scoped to its series (or to the migration detail). Called with the
     * migration id; the page decides where to route.
     */
    onOpenMigration?: (migrationId: string) => void;
    /**
     * When the tree fetch failed, message + retry live here. The canvas
     * shows an inline overlay so the empty surface doesn't look "loaded".
     * Null when the tree loaded (or is still loading — the page handles
     * the loading skeleton before mounting the canvas).
     */
    error?: { message: string; onRetry: () => void } | null;
    /**
     * Empty-state CTA click. When set, the "No series yet" empty state
     * renders a "Create your first series" button; the page opens the
     * MigrationSeriesCreateModal in response so modal state stays owned
     * by one caller. When null, the empty state renders text-only.
     */
    onCreateSeries?: (() => void) | null;
    /**
     * Popover slot — receives the anchor and container size so the page
     * can render a popover positioned consistently with pan/zoom. Only
     * rendered when a real selection is set.
     */
    popover?: Snippet<
      [{ anchor: { x: number; y: number }; containerSize: { width: number; height: number } }]
    >;
  }

  let {
    vm,
    selectedMigrationId,
    selectedSeriesId,
    canvasState,
    onSelectMigration,
    onSelectLane,
    onOpenActions,
    onOpenMigration,
    error = null,
    onCreateSeries = null,
    popover,
  }: Props = $props();

  const ZOOM_STEP = 1.1;

  const orientation = $derived(canvasState.snapshot.orientation);
  const layout = $derived(layoutSeriesTreeLanes(vm, { orientation }));
  const navIndex = $derived(indexLanes(layout));

  // ── Bounds → canvas state (drives fit + clamp) ────────────────────────
  let reflowing = $state(false);
  let previousBoundsKey: string | null = null;
  let reflowTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const bounds = layout.migrations.length === 0 && layout.laneHeaders.length === 0
      ? null
      : layout.bounds;
    const key = bounds ? `${bounds.minX}|${bounds.minY}|${bounds.maxX}|${bounds.maxY}` : null;
    untrack(() => {
      canvasState.setBounds(bounds);
      const changed = previousBoundsKey !== null && previousBoundsKey !== key;
      previousBoundsKey = key;
      if (!changed) return;
      if (panPointerId !== null) return;
      reflowing = true;
      if (reflowTimer) clearTimeout(reflowTimer);
      reflowTimer = setTimeout(() => {
        reflowTimer = null;
        reflowing = false;
      }, 220);
    });
  });

  const filters = $derived(canvasState.snapshot.filters);
  const viewport = $derived(canvasState.snapshot.viewport);
  const focusLaneId = $derived(canvasState.snapshot.focusLaneId);

  // Migration-level filter match: a migration matches when its series's
  // status matches the chip set AND (if the search term is set) either
  // its label, version or its series's name matches. The filter chips
  // themselves live on the toolbar; the "N of M" count reflects
  // migration-node count so the reader sees what the tree is showing.
  const matchedMigrationIds = $derived.by(() => {
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const out = new Set<string>();
    for (const lane of vm.lanes) {
      if (!canvasState.matchesFilter(lane.raw)) continue;
      for (const migration of lane.migrations) {
        if (!matchesMigrationSearch(migration, filters.search)) continue;
        out.add(migration.migrationId);
      }
    }
    return out;
  });

  const totalMigrations = $derived(vm.migrationCount);
  const matchedCount = $derived(matchedMigrationIds.size);

  function matchesMigrationSearch(node: MigrationNodeVM, search: string): boolean {
    if (!search) return true;
    return (
      node.label.toLowerCase().includes(search) ||
      node.version.toLowerCase().includes(search)
    );
  }

  // ── Container size observer ─────────────────────────────────────────
  let containerEl: HTMLDivElement | null = $state(null);
  let resizeObserver: ResizeObserver | null = null;

  $effect(() => {
    if (!containerEl) return;
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        untrack(() => canvasState.setSize({ width, height }));
      }
    });
    resizeObserver.observe(containerEl);
    return () => {
      resizeObserver?.disconnect();
      resizeObserver = null;
      if (reflowTimer) {
        clearTimeout(reflowTimer);
        reflowTimer = null;
      }
    };
  });

  // Auto-fit on first stable size+bounds; re-arm when the viewport is
  // reset externally (schema-epoch bump on the page).
  let didInitialFit = false;
  $effect(() => {
    const vp = canvasState.snapshot.viewport;
    const isDefault = vp.scale === 1 && vp.tx === 0 && vp.ty === 0;
    if (didInitialFit && isDefault) didInitialFit = false;
    if (didInitialFit) return;
    if (canvasState.snapshot.size.width <= 0) return;
    if (layout.migrations.length === 0 && layout.laneHeaders.length === 0) return;
    if (!isDefault) {
      didInitialFit = true;
      return;
    }
    untrack(() => {
      canvasState.fitToView();
      didInitialFit = true;
    });
  });

  // ── Pan + pinch (same shape as the old canvas) ────────────────────────
  let panPointerId: number | null = $state(null);
  let lastPan = { x: 0, y: 0 };
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const activePointers = new Map<number, { x: number; y: number }>();
  let pinchStartDistance = 0;
  let pinchLastCenter: { x: number; y: number } | null = null;

  function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  function handleBackgroundPointerDown(e: PointerEvent): void {
    if ((e.target as SVGElement).closest("[data-node]")) return;
    if ((e.target as SVGElement).closest("[data-lane]")) return;
    if (e.button !== 0) return;

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);

    if (activePointers.size === 1) {
      panPointerId = e.pointerId;
      lastPan = { x: e.clientX, y: e.clientY };
      if (reflowing) {
        if (reflowTimer) {
          clearTimeout(reflowTimer);
          reflowTimer = null;
        }
        reflowing = false;
      }
    } else if (activePointers.size === 2) {
      const [a, b] = [...activePointers.values()];
      pinchStartDistance = distance(a, b);
      pinchLastCenter = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      panPointerId = null;
    }
    e.preventDefault();
  }

  function handlePointerMove(e: PointerEvent): void {
    if (!activePointers.has(e.pointerId)) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointers.size === 2) {
      const [a, b] = [...activePointers.values()];
      const currentDistance = distance(a, b);
      if (pinchStartDistance <= 0 || !pinchLastCenter) return;
      const factor = currentDistance / pinchStartDistance;
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
      const anchorX = center.x - rect.left;
      const anchorY = center.y - rect.top;
      canvasState.zoomAt(factor, anchorX, anchorY);
      canvasState.pan(center.x - pinchLastCenter.x, center.y - pinchLastCenter.y);
      pinchStartDistance = currentDistance;
      pinchLastCenter = center;
      return;
    }

    if (panPointerId !== e.pointerId) return;
    const dx = e.clientX - lastPan.x;
    const dy = e.clientY - lastPan.y;
    lastPan = { x: e.clientX, y: e.clientY };
    canvasState.pan(dx, dy);
  }

  function handlePointerUp(e: PointerEvent): void {
    if (!activePointers.has(e.pointerId)) return;
    (e.currentTarget as SVGSVGElement).releasePointerCapture(e.pointerId);
    activePointers.delete(e.pointerId);
    if (activePointers.size === 1) {
      const [[id, pos]] = [...activePointers.entries()];
      panPointerId = id;
      lastPan = { x: pos.x, y: pos.y };
      pinchStartDistance = 0;
      pinchLastCenter = null;
    } else if (activePointers.size === 0) {
      panPointerId = null;
      pinchStartDistance = 0;
      pinchLastCenter = null;
    }
  }

  function handleWheel(e: WheelEvent): void {
    e.preventDefault();
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const ax = e.clientX - rect.left;
    const ay = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
    canvasState.zoomAt(factor, ax, ay);
  }

  // ── Node interactions ──────────────────────────────────────────────────
  function handleNodeEnter(e: PointerEvent, node: PositionedMigrationNode): void {
    const rect = containerEl?.getBoundingClientRect();
    if (!rect) return;
    canvasState.setHover({
      nodeId: node.migrationId,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }

  function handleNodeMove(e: PointerEvent, node: PositionedMigrationNode): void {
    if (canvasState.snapshot.hover.nodeId !== node.migrationId) return;
    const rect = containerEl?.getBoundingClientRect();
    if (!rect) return;
    canvasState.setHover({
      nodeId: node.migrationId,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }

  function handleNodeLeave(node: PositionedMigrationNode): void {
    if (canvasState.snapshot.hover.nodeId === node.migrationId) canvasState.clearHover();
  }

  function handleNodeSelect(node: PositionedMigrationNode): void {
    onSelectMigration(node.migrationId);
    onSelectLane(node.seriesId);
  }

  function handleNodeOpen(node: PositionedMigrationNode): void {
    if (selectedMigrationId !== node.migrationId) onSelectMigration(node.migrationId);
    onOpenMigration?.(node.migrationId);
  }

  function handleLaneSelect(seriesId: string): void {
    onSelectLane(seriesId);
    // Also pick the lane's tail (first) migration if no migration is
    // selected yet, so the popover has something to anchor on.
    if (!selectedMigrationId) {
      const laneVm = vm.lanes.find((l) => l.seriesId === seriesId);
      const first = laneVm?.migrations[0]?.migrationId;
      if (first) onSelectMigration(first);
    }
  }

  // ── Dim (filter + focus-lane) ─────────────────────────────────────────
  function isDim(node: PositionedMigrationNode): boolean {
    if (matchedMigrationIds.size !== totalMigrations && !matchedMigrationIds.has(node.migrationId)) {
      return true;
    }
    if (focusLaneId && node.seriesId !== focusLaneId) return true;
    return false;
  }

  const hoveredMigration = $derived.by(() => {
    const id = canvasState.snapshot.hover.nodeId;
    if (!id) return null;
    for (const lane of vm.lanes) {
      const found = lane.migrations.find((m) => m.migrationId === id);
      if (found) return { lane, migration: found };
    }
    return null;
  });

  const viewportTransform = $derived(
    `matrix(${viewport.scale} 0 0 ${viewport.scale} ${viewport.tx} ${viewport.ty})`
  );

  // ── Popover anchor ─────────────────────────────────────────────────────
  function nodeAnchorFor(id: string | null): { x: number; y: number } | null {
    if (!id) return null;
    const node = layout.migrationIndex.get(id);
    if (!node) return null;
    const cx = node.x + node.w / 2;
    const cy = node.y;
    return {
      x: cx * viewport.scale + viewport.tx,
      y: cy * viewport.scale + viewport.ty,
    };
  }

  const selectedAnchor = $derived(nodeAnchorFor(selectedMigrationId));
  const containerSize = $derived(canvasState.snapshot.size);

  // Scroll the selected migration into view if off-screen.
  $effect(() => {
    if (!selectedMigrationId) return;
    const anchor = nodeAnchorFor(selectedMigrationId);
    if (!anchor) return;
    const size = containerSize;
    if (size.width <= 0) return;
    const margin = 80;
    const out =
      anchor.x < margin ||
      anchor.x > size.width - margin ||
      anchor.y < margin ||
      anchor.y > size.height - margin;
    if (!out) return;
    const dx = size.width / 2 - anchor.x;
    const dy = size.height / 2 - anchor.y;
    untrack(() => canvasState.pan(dx, dy));
  });

  // ── Keyboard shortcuts ─────────────────────────────────────────────────
  $effect(() => {
    if (typeof window === "undefined") return;
    const listener = (e: KeyboardEvent): void => handleKey(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (target.isContentEditable) return true;
    return false;
  }

  function focusSearchInput(): void {
    if (!containerEl) return;
    const canvasRoot = containerEl.closest(".ser-tree");
    const input = canvasRoot?.querySelector<HTMLInputElement>('input[type="search"]');
    input?.focus();
    input?.select();
  }

  function handleKey(e: KeyboardEvent): void {
    if (isEditableTarget(e.target)) return;
    if (canvasState.snapshot.helpOpen) {
      if (e.key === "Escape" || e.key === "?") {
        e.preventDefault();
        canvasState.setHelpOpen(false);
      }
      return;
    }
    if (e.key === "?") {
      e.preventDefault();
      canvasState.toggleHelp();
      return;
    }
    if (e.key === "Escape") {
      if (focusLaneId) {
        e.preventDefault();
        canvasState.clearFocusLane();
        return;
      }
      if (selectedMigrationId || selectedSeriesId) {
        e.preventDefault();
        onSelectMigration(null);
        onSelectLane(null);
      }
      return;
    }
    if (e.key === "f" || e.key === "F") {
      e.preventDefault();
      canvasState.fitToView();
      return;
    }
    if (e.key === "0") {
      e.preventDefault();
      canvasState.resetZoom();
      return;
    }
    if (e.key === "+" || e.key === "=") {
      e.preventDefault();
      const size = canvasState.snapshot.size;
      canvasState.zoomAt(ZOOM_STEP, size.width / 2, size.height / 2);
      return;
    }
    if (e.key === "-" || e.key === "_") {
      e.preventDefault();
      const size = canvasState.snapshot.size;
      canvasState.zoomAt(1 / ZOOM_STEP, size.width / 2, size.height / 2);
      return;
    }
    if (e.key === "o" || e.key === "O") {
      e.preventDefault();
      canvasState.cycleOrientation();
      return;
    }
    if (e.key === "/") {
      e.preventDefault();
      focusSearchInput();
      return;
    }
    if (e.key === "a" || e.key === "A") {
      e.preventDefault();
      const jumpLane = vm.activeSeriesId;
      if (jumpLane) {
        onSelectLane(jumpLane);
        const laneVm = vm.lanes.find((l) => l.seriesId === jumpLane);
        const first = laneVm?.migrations[0]?.migrationId ?? null;
        if (first) onSelectMigration(first);
        return;
      }
      const fallback = firstFocusable(navIndex);
      if (fallback) onSelectMigration(fallback);
      return;
    }
    if (e.key === ".") {
      e.preventDefault();
      if (selectedMigrationId && onOpenActions) onOpenActions();
      return;
    }
    if (e.key === "Enter") {
      if (selectedMigrationId && onOpenMigration) {
        e.preventDefault();
        onOpenMigration(selectedMigrationId);
      }
      return;
    }
    if (e.key === "[") {
      e.preventDefault();
      if (selectedMigrationId) {
        const next = stepFrom(selectedMigrationId, "prev-lane", navIndex);
        if (next) {
          onSelectMigration(next);
          const parent = layout.migrationIndex.get(next)?.seriesId ?? null;
          onSelectLane(parent);
        }
      }
      return;
    }
    if (e.key === "]") {
      e.preventDefault();
      if (selectedMigrationId) {
        const next = stepFrom(selectedMigrationId, "next-lane", navIndex);
        if (next) {
          onSelectMigration(next);
          const parent = layout.migrationIndex.get(next)?.seriesId ?? null;
          onSelectLane(parent);
        }
      }
      return;
    }
    const dir = resolveArrowKey(e.key, orientation);
    if (!dir) return;
    e.preventDefault();
    const fromId = selectedMigrationId ?? firstFocusable(navIndex);
    if (!fromId) return;
    if (!selectedMigrationId) {
      onSelectMigration(fromId);
      return;
    }
    const next = stepFrom(fromId, dir, navIndex);
    if (next) {
      onSelectMigration(next);
      const laneId = layout.migrationIndex.get(next)?.seriesId ?? null;
      onSelectLane(laneId);
    }
  }

  function handleOrientationClick(): void {
    canvasState.cycleOrientation();
  }

  function statusFilterHandler(status: MigrationSeriesStatus): void {
    canvasState.toggleStatus(status);
  }

  // ── Right-click focus-lane ────────────────────────────────────────────
  function handleBackgroundContextMenu(e: MouseEvent): void {
    if ((e.target as SVGElement).closest("[data-node]")) return;
    if ((e.target as SVGElement).closest("[data-lane]")) return;
    if (focusLaneId === null) return;
    e.preventDefault();
    canvasState.clearFocusLane();
  }

  function handleLaneContextMenu(e: MouseEvent, seriesId: string): void {
    e.preventDefault();
    if (focusLaneId === seriesId) canvasState.clearFocusLane();
    else canvasState.setFocusLane(seriesId);
  }

  function handleNodeContextMenu(e: MouseEvent, node: PositionedMigrationNode): void {
    e.preventDefault();
    if (focusLaneId === node.seriesId) canvasState.clearFocusLane();
    else canvasState.setFocusLane(node.seriesId);
  }
</script>

<div class="ser-tree">
  <SeriesTreeToolbar
    {filters}
    {matchedCount}
    totalCount={totalMigrations}
    {orientation}
    scalePercent={Math.round(viewport.scale * 100)}
    onToggleStatus={statusFilterHandler}
    onSetHasPending={(v) => canvasState.setHasPending(v)}
    onSetHasFailed={(v) => canvasState.setHasFailed(v)}
    onSetSearch={(t) => canvasState.setSearch(t)}
    onClearFilters={() => canvasState.clearFilters()}
    onCycleOrientation={handleOrientationClick}
    onFitToView={() => canvasState.fitToView()}
    onResetZoom={() => canvasState.resetZoom()}
    onToggleHelp={() => canvasState.toggleHelp()}
  />

  <div class="ser-tree__hud">
    <SeriesTreeLegend presentSeverities={vm.presentSeverities} />
    <SeriesTreeAnomalyBanner anomalies={vm.anomalies} />
    {#if focusLaneId}
      {@const focused = vm.lanes.find((l) => l.seriesId === focusLaneId)}
      <span class="ser-tree__focus-chip" role="status">
        Focused: <strong>{focused?.name ?? "series"}</strong>
        <button
          type="button"
          class="ser-tree__focus-chip-clear"
          onclick={() => canvasState.clearFocusLane()}
          aria-label="Clear focus scope">×</button
        >
      </span>
    {/if}
  </div>

  <div
    class="ser-tree__viewport"
    bind:this={containerEl}
    class:ser-tree__viewport--panning={panPointerId !== null}
  >
    <svg
      class="ser-tree__svg"
      width="100%"
      height="100%"
      role="tree"
      aria-label="Migration series tree"
      tabindex={-1}
      onpointerdown={handleBackgroundPointerDown}
      onpointermove={handlePointerMove}
      onpointerup={handlePointerUp}
      onpointercancel={handlePointerUp}
      onwheel={handleWheel}
      oncontextmenu={handleBackgroundContextMenu}
    >
      <g
        class="ser-tree__viewport-g"
        class:ser-tree__viewport-g--reflowing={reflowing}
        transform={viewportTransform}
      >
        <!-- Lanes (bands + headers) render behind everything else. -->
        <g class="ser-tree__lanes">
          {#each layout.laneHeaders as header (header.seriesId)}
            <g
              role="group"
              aria-label={`Lane ${header.name}`}
              oncontextmenu={(e) => handleLaneContextMenu(e, header.seriesId)}
            >
              <SeriesLane
                {header}
                selected={selectedSeriesId === header.seriesId}
                onSelect={() => handleLaneSelect(header.seriesId)}
              />
            </g>
          {/each}
        </g>

        <!-- Edges live between lanes and nodes so the nodes sit on top. -->
        <g class="ser-tree__edges" aria-hidden="true">
          {#each layout.chainEdges as edge (edge.key)}
            <ChainEdge {edge} />
          {/each}
          {#each layout.forkEdges as edge (edge.key)}
            <ForkEdge {edge} />
          {/each}
          {#each layout.mergeArcs as arc (arc.key)}
            <MergeArc {arc} />
          {/each}
          {#each layout.conflictEdges as edge (edge.key)}
            <ConflictEdge {edge} />
          {/each}
        </g>

        <g class="ser-tree__nodes">
          {#each layout.migrations as node (node.migrationId)}
            <g
              role="presentation"
              aria-hidden="true"
              oncontextmenu={(e) => handleNodeContextMenu(e, node)}
            >
              <MigrationNode
                {node}
                selected={selectedMigrationId === node.migrationId}
                dim={isDim(node)}
                onSelect={() => handleNodeSelect(node)}
                onOpen={() => handleNodeOpen(node)}
                onEnter={(e) => handleNodeEnter(e, node)}
                onMove={(e) => handleNodeMove(e, node)}
                onLeave={() => handleNodeLeave(node)}
              />
            </g>
          {/each}
        </g>
      </g>
    </svg>

    {#if hoveredMigration}
      {@const h = hoveredMigration}
      {@const hover = canvasState.snapshot.hover}
      <div
        class="ser-tree__tooltip"
        role="tooltip"
        style:left="{hover.x + 12}px"
        style:top="{hover.y + 12}px"
      >
        <strong>{h.migration.version}</strong>
        <span class="ser-tree__tooltip-status" data-status={h.migration.status}
          >{h.migration.status}</span
        >
        <div class="ser-tree__tooltip-lane">
          in <em>{h.lane.name}</em>
          {h.lane.isActive ? "(active)" : h.lane.status !== "active" ? `(${h.lane.status})` : ""}
        </div>
        {#if h.migration.error}
          <div class="ser-tree__tooltip-error">{h.migration.error}</div>
        {/if}
      </div>
    {/if}

    {#if popover && selectedAnchor && containerSize.width > 0}
      {@render popover({ anchor: selectedAnchor, containerSize })}
    {/if}

    {#if error}
      <div class="ser-tree__empty ser-tree__empty--error" role="alert">
        <h2>Couldn't load the series tree</h2>
        <p class="ser-tree__empty-message">{error.message}</p>
        <button type="button" class="ser-tree__empty-link" onclick={error.onRetry}>Retry</button>
      </div>
    {:else if layout.migrations.length === 0 && layout.laneHeaders.length === 0}
      <div class="ser-tree__empty">
        <h2>No series yet</h2>
        <p>Every connection starts with an implicit main branch. Create a series to fan out.</p>
        {#if onCreateSeries}
          <button type="button" class="ser-tree__empty-cta" onclick={onCreateSeries}>
            Create your first series
          </button>
        {/if}
      </div>
    {:else if matchedCount === 0 && totalMigrations > 0}
      <div class="ser-tree__empty ser-tree__empty--overlay">
        <p>
          No migrations match filters.
          <button
            type="button"
            class="ser-tree__empty-link"
            onclick={() => canvasState.clearFilters()}>Clear filters</button
          >
        </p>
      </div>
    {/if}
  </div>
</div>

<SeriesTreeShortcutsHelp
  open={canvasState.snapshot.helpOpen}
  onClose={() => canvasState.setHelpOpen(false)}
/>

<style>
  .ser-tree {
    position: relative;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: var(--radius-lg, 12px);
    padding: 0.5rem;
    display: grid;
    gap: 0.5rem;
    min-height: 480px;
  }

  .ser-tree__hud {
    display: flex;
    align-items: flex-start;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0 0.25rem;
  }

  .ser-tree__focus-chip {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-size: 0.6875rem;
    color: var(--brand);
    padding: 2px 4px 2px 8px;
    border: 1px solid var(--brand-border);
    background: color-mix(in oklab, var(--brand) 6%, var(--surface));
    border-radius: 999px;
  }

  .ser-tree__focus-chip strong {
    color: var(--text-primary);
    font-weight: 600;
    max-width: 12rem;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .ser-tree__focus-chip-clear {
    background: transparent;
    border: none;
    color: var(--text-muted);
    cursor: pointer;
    font-size: 0.875rem;
    line-height: 1;
    padding: 0 4px;
    border-radius: 4px;
  }

  .ser-tree__focus-chip-clear:hover {
    background: var(--surface-subtle);
    color: var(--text-primary);
  }

  .ser-tree__viewport {
    position: relative;
    overflow: hidden;
    border-radius: 8px;
    background: var(--bg);
    background-image: radial-gradient(
      color-mix(in oklab, var(--text-muted) 12%, transparent) 1px,
      transparent 1px
    );
    background-size: 24px 24px;
    min-height: 400px;
    touch-action: none;
  }

  .ser-tree__viewport--panning {
    cursor: grabbing;
  }

  .ser-tree__svg {
    display: block;
    width: 100%;
    height: 100%;
    cursor: grab;
  }

  .ser-tree__viewport--panning .ser-tree__svg {
    cursor: grabbing;
  }

  .ser-tree__viewport-g--reflowing {
    transition: transform 250ms ease-in-out;
  }

  .ser-tree__tooltip {
    position: absolute;
    z-index: 5;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-md);
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 0.75rem;
    max-width: 280px;
    display: grid;
    gap: 3px;
    pointer-events: none;
  }

  .ser-tree__tooltip strong {
    color: var(--text-primary);
    font-weight: 600;
    font-family:
      "JetBrains Mono", ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, monospace;
  }

  .ser-tree__tooltip-status {
    display: inline-block;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-subtle);
    border: 1px solid var(--border);
    font-size: 0.625rem;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--text-muted);
    justify-self: start;
  }

  .ser-tree__tooltip-status[data-status="applied"] {
    color: var(--series-active);
    border-color: var(--series-active);
  }

  .ser-tree__tooltip-status[data-status="failed"] {
    color: var(--series-error, #d64545);
    border-color: var(--series-error, #d64545);
  }

  .ser-tree__tooltip-lane {
    color: var(--text-muted);
  }

  .ser-tree__tooltip-lane em {
    color: var(--text-secondary);
    font-style: normal;
    font-weight: 600;
  }

  .ser-tree__tooltip-error {
    color: var(--series-error, #d64545);
    line-height: 1.35;
  }

  .ser-tree__empty {
    position: absolute;
    inset: 0;
    display: grid;
    place-content: center;
    text-align: center;
    color: var(--text-secondary);
    padding: 2rem;
    pointer-events: none;
  }

  .ser-tree__empty--overlay {
    background: color-mix(in oklab, var(--surface) 70%, transparent);
    backdrop-filter: blur(2px);
  }

  .ser-tree__empty--error {
    background: color-mix(in oklab, var(--series-error) 6%, var(--surface));
    pointer-events: auto;
  }

  .ser-tree__empty--error h2 {
    color: var(--series-error);
  }

  .ser-tree__empty-message {
    max-width: 28rem;
    color: var(--text-secondary);
  }

  .ser-tree__empty h2 {
    margin: 0 0 0.25rem;
    font-size: 1rem;
    color: var(--text-primary);
  }

  .ser-tree__empty-link {
    background: none;
    border: none;
    color: var(--brand);
    cursor: pointer;
    text-decoration: underline;
    font: inherit;
    padding: 0 0 0 0.25rem;
    pointer-events: auto;
  }

  .ser-tree__empty-cta {
    margin-top: 0.75rem;
    background: var(--brand);
    color: var(--btn-primary-text, #fff);
    border: 1px solid var(--brand);
    padding: 6px 14px;
    border-radius: 8px;
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    pointer-events: auto;
  }

  .ser-tree__empty-cta:hover {
    background: var(--brand-hover);
    border-color: var(--brand-hover);
  }

  @media (prefers-reduced-motion: reduce) {
    .ser-tree__viewport-g--reflowing {
      transition: none !important;
    }
  }
</style>
