<script lang="ts">
  import { untrack, type Snippet } from "svelte";
  import type { MigrationSeriesResponse, MigrationSeriesStatus } from "$lib/api/types";
  import type { SeriesTreeCanvasState } from "$lib/stores/migrations/series-tree-canvas-state.svelte";
  import { layoutSeriesTree, type PositionedNode } from "./layout";
  import SeriesTreeLegend from "./SeriesTreeLegend.svelte";
  import SeriesTreeToolbar from "./SeriesTreeToolbar.svelte";
  import SeriesTreeShortcutsHelp from "./SeriesTreeShortcutsHelp.svelte";
  import SeriesNode from "./SeriesNode.svelte";
  import SeriesEdge from "./SeriesEdge.svelte";
  import {
    indexTree,
    resolveArrowKey,
    stepFrom,
    firstFocusable,
    subtreeClosure,
  } from "./navigation";

  /**
   * Phase 3 canvas — SVG viewport with pan / wheel-zoom / fit-to-view / hover
   * tooltip / topology-preserving filter dim, plus orientation swap, full
   * keyboard navigation, and a slot for a node popover the page positions
   * with the exported `popover` snippet-slot (see `nodeAnchorFor` below).
   *
   * The viewport is a single `<g class="viewport" transform="matrix(...)">`
   * so pan/zoom composites cheaply and no per-node re-layout runs on view
   * changes. Filtering paints matching nodes fully and non-matching nodes at
   * ~0.25 opacity with pointer-events off — hiding them would leave dangling
   * edges mid-tree.
   */
  interface Props {
    items: readonly MigrationSeriesResponse[];
    activeSeriesId: string | null;
    selectedSeriesId: string | null;
    canvasState: SeriesTreeCanvasState;
    onSelect: (id: string | null) => void;
    /**
     * Called when the user requests the actions menu (`.` shortcut or the
     * Actions button in the popover). The page hosts the actual menu inside
     * the popover slot; this callback lets a keyboard invocation surface it
     * without an on-screen click.
     */
    onOpenActions?: () => void;
    /**
     * Plan § 6.2: dblclick or Enter-on-selected navigates to the timeline
     * pre-scoped to the given series. Wired by the page (goto to the
     * timeline route with `?series=<id>`). No-op when null.
     */
    onNavigateToTimeline?: (id: string) => void;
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
     * Popover slot — receives the selected node's screen anchor and the
     * container size so the page can position a popover consistently with
     * pan/zoom. Only rendered when a real node is selected.
     */
    popover?: Snippet<
      [{ anchor: { x: number; y: number }; containerSize: { width: number; height: number } }]
    >;
  }

  let {
    items,
    activeSeriesId,
    selectedSeriesId,
    canvasState,
    onSelect,
    onOpenActions,
    onNavigateToTimeline,
    error = null,
    onCreateSeries = null,
    popover,
  }: Props = $props();

  const ZOOM_STEP = 1.1;

  const orientation = $derived(canvasState.snapshot.orientation);
  const layout = $derived(layoutSeriesTree(items, { orientation }));
  const treeIndex = $derived(indexTree(layout));

  // Feed layout bounds into the canvas state so fitToView + viewport clamping
  // have something to constrain against. Untracked write inside $effect
  // prevents feedback (the state doesn't drive layout, only reads from it).
  //
  // Also flags `reflowing` for 200ms when bounds shift on a live event
  // (add / archive / merge) so the viewport transform animates instead of
  // teleporting. Skipped on the initial arrival (previousBoundsKey === null)
  // and while the user is holding a pan drag — a mid-drag transition would
  // fight the cursor.
  let reflowing = $state(false);
  let previousBoundsKey: string | null = null;
  let reflowTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const bounds = layout.nodes.length === 0 ? null : layout.bounds;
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

  // Match set — computed once per (items, filters) change and reused for
  // dim classes and the "N of M" count in the filter chip row.
  const matchedIds = $derived.by(() => {
    // Plain Set: the derived value is treated as immutable (rebuilt whole
    // on every (items, filters) change), so SvelteSet's per-key tracking
    // would add overhead the immutable-projection pattern doesn't need.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const out = new Set<string>();
    for (const s of items) {
      if (canvasState.matchesFilter(s)) out.add(s.id);
    }
    return out;
  });

  const matchedCount = $derived(matchedIds.size);
  const totalCount = $derived(items.length);

  // Container size observer — the viewport matrix works in container pixels,
  // so a resize needs to feed the state so clamping + fit stay correct.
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

  // Auto-fit on first render once size + bounds are both known and the user
  // hasn't panned or zoomed yet (viewport still at defaults). Subsequent
  // renders leave the viewport alone so restore-from-storage sticks — with
  // one exception: if the page calls `resetViewportForSchemaChange()` (or
  // anything else that returns the viewport to defaults after we already
  // fit), we re-arm so the next stable size+bounds pair triggers a fit.
  let didInitialFit = false;
  $effect(() => {
    const vp = canvasState.snapshot.viewport;
    const isDefault = vp.scale === 1 && vp.tx === 0 && vp.ty === 0;
    if (didInitialFit && isDefault) {
      // Viewport was reset externally (schema epoch, force reset). Re-arm.
      didInitialFit = false;
    }
    if (didInitialFit) return;
    if (canvasState.snapshot.size.width <= 0) return;
    if (layout.nodes.length === 0) return;
    if (!isDefault) {
      didInitialFit = true;
      return;
    }
    untrack(() => {
      canvasState.fitToView();
      didInitialFit = true;
    });
  });

  // ── Pan + pinch (pointer gestures on background) ──────────────────────────
  //
  // Pointer bookkeeping supports both single-pointer pan and two-pointer
  // pinch. The rules:
  // - 1 active pointer → pan by delta (mouse, single-finger touch, pen).
  // - 2 active pointers → pinch: derive zoom factor from distance ratio,
  //   anchor at the midpoint; midpoint delta also contributes translation
  //   so a two-finger drag pans while pinching.
  // - 3+ pointers → ignore extras; keep tracking the two we started with.
  // - When we drop from 2 → 1, reset the pan baseline so the surviving
  //   finger's next move doesn't jump.
  //
  // `activePointers` holds live pointer id → last (clientX, clientY).
  // `panPointerId` is `$state` so the template's grabbing-cursor class
  // reacts; the rest is plain closure state to keep the Map off the
  // reactive snapshot.

  let panPointerId: number | null = $state(null);
  let lastPan = { x: 0, y: 0 };
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const activePointers = new Map<number, { x: number; y: number }>();
  let pinchStartDistance = 0;
  let pinchLastCenter: { x: number; y: number } | null = null;

  function distance(a: { x: number; y: number }, b: { x: number; y: number }): number {
    const dx = a.x - b.x;
    const dy = a.y - b.y;
    return Math.hypot(dx, dy);
  }

  function handleBackgroundPointerDown(e: PointerEvent): void {
    if ((e.target as SVGElement).closest("[data-node]")) return;
    // Mouse: only primary button. Touch/pen: `button === 0` too.
    if (e.button !== 0) return;

    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);

    if (activePointers.size === 1) {
      panPointerId = e.pointerId;
      lastPan = { x: e.clientX, y: e.clientY };
      // A pan starting mid-reflow would fight the ease; kill the transition
      // immediately so the grab feels tight.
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
      // While pinching, don't also single-pan; pan resumes when we drop
      // back to one pointer.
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
      // Zoom by delta ratio (not cumulative) so incremental moves compose
      // smoothly; reset the baseline so the next move measures fresh.
      canvasState.zoomAt(factor, anchorX, anchorY);
      // Add the midpoint drift as pan so a two-finger drag also translates.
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
      // Dropped from pinch back to pan: promote the surviving pointer and
      // reset the pan baseline so its next move measures from here.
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

  // ── Wheel-zoom, cursor-anchored ───────────────────────────────────────────

  function handleWheel(e: WheelEvent): void {
    // Consume all wheel events so the outer page doesn't scroll while the
    // user is zooming inside the canvas. The container is `overflow: hidden`
    // so there's nothing to scroll anyway.
    e.preventDefault();
    const rect = (e.currentTarget as SVGSVGElement).getBoundingClientRect();
    const ax = e.clientX - rect.left;
    const ay = e.clientY - rect.top;
    const factor = e.deltaY < 0 ? ZOOM_STEP : 1 / ZOOM_STEP;
    canvasState.zoomAt(factor, ax, ay);
  }

  // ── Hover tooltip ────────────────────────────────────────────────────────

  function handleNodeEnter(e: PointerEvent, node: PositionedNode): void {
    if (node.isExternalBase || !node.series) return;
    const rect = containerEl?.getBoundingClientRect();
    if (!rect) return;
    canvasState.setHover({
      seriesId: node.id,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }

  function handleNodeMove(e: PointerEvent, node: PositionedNode): void {
    if (node.isExternalBase) return;
    if (canvasState.snapshot.hover.seriesId !== node.id) return;
    const rect = containerEl?.getBoundingClientRect();
    if (!rect) return;
    canvasState.setHover({
      seriesId: node.id,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  }

  function handleNodeLeave(node: PositionedNode): void {
    if (canvasState.snapshot.hover.seriesId === node.id) canvasState.clearHover();
  }

  const hoveredSeries = $derived.by(() => {
    const id = canvasState.snapshot.hover.seriesId;
    if (!id) return null;
    return items.find((s) => s.id === id) ?? null;
  });

  // ── Paint helpers ────────────────────────────────────────────────────────

  function isActive(node: PositionedNode): boolean {
    return !node.isExternalBase && node.id === activeSeriesId;
  }

  function isSelected(node: PositionedNode): boolean {
    return !node.isExternalBase && node.id === selectedSeriesId;
  }

  const focusScope = $derived.by(() => {
    const id = canvasState.snapshot.focusSubtreeId;
    if (!id) return null;
    return subtreeClosure(id, treeIndex);
  });

  function isDim(node: PositionedNode): boolean {
    if (node.isExternalBase) return false;
    // Filter dim: only if the filter set actually excludes anything.
    if (matchedIds.size !== items.length && !matchedIds.has(node.id)) return true;
    // Focus dim: right-click scope trims to a single subtree.
    if (focusScope && !focusScope.has(node.id)) return true;
    return false;
  }

  function handleNodeClick(node: PositionedNode): void {
    if (node.isExternalBase) return;
    onSelect(node.id);
  }

  function handleNodeDoubleClick(node: PositionedNode): void {
    if (node.isExternalBase) return;
    // Plan § 6.2: dblclick navigates to the timeline scoped to this series.
    // Also select so the resulting page's ?series= deep-link sync stays
    // consistent if the target page uses the same seriesState.
    if (selectedSeriesId !== node.id) onSelect(node.id);
    onNavigateToTimeline?.(node.id);
  }

  function handleNodeContextMenu(e: MouseEvent, node: PositionedNode): void {
    if (node.isExternalBase) return;
    // Right-click on a node scopes the visible dim to that node's
    // ancestor+descendant closure (plan § 6.1 optional focus subtree).
    // Right-clicking the same node again clears it (toggle).
    e.preventDefault();
    if (canvasState.snapshot.focusSubtreeId === node.id) {
      canvasState.clearFocusSubtree();
    } else {
      canvasState.setFocusSubtree(node.id);
    }
  }

  function handleBackgroundContextMenu(e: MouseEvent): void {
    // Right-click on empty canvas clears the focus scope, if any.
    if ((e.target as SVGElement).closest("[data-node]")) return;
    if (canvasState.snapshot.focusSubtreeId === null) return;
    e.preventDefault();
    canvasState.clearFocusSubtree();
  }

  function nodeLabel(node: PositionedNode): string {
    if (node.isExternalBase) return "External base";
    return node.series?.name ?? node.id;
  }

  function pendingLabel(node: PositionedNode): string {
    if (node.isExternalBase || !node.series) return "";
    const s = node.series;
    return `${s.pending_count} pending · ${s.applied_count} applied${
      s.failed_count > 0 ? ` · ${s.failed_count} failed` : ""
    }`;
  }

  function statusFilterHandler(status: MigrationSeriesStatus): void {
    canvasState.toggleStatus(status);
  }

  const viewportTransform = $derived(
    `matrix(${viewport.scale} 0 0 ${viewport.scale} ${viewport.tx} ${viewport.ty})`
  );

  // ── Node anchor (selected → popover position, `a` jump-to-active) ───────

  /** Screen coordinates for a node id, relative to the canvas container. */
  function nodeAnchorFor(id: string | null): { x: number; y: number } | null {
    if (!id) return null;
    const node = treeIndex.byId.get(id);
    if (!node || node.isExternalBase) return null;
    // Anchor on the right edge (in TB) so the popover doesn't cover the node.
    // Screen = content * scale + translation; done in container-relative px.
    const cx = node.x + node.w / 2;
    const cy = node.y;
    return {
      x: cx * viewport.scale + viewport.tx,
      y: cy * viewport.scale + viewport.ty,
    };
  }

  const selectedAnchor = $derived(nodeAnchorFor(selectedSeriesId));

  const containerSize = $derived(canvasState.snapshot.size);

  // Scroll the selected node into view via a pan that centers it, whenever the
  // selection changes to a node whose current screen position is off-viewport.
  // (Zoom is preserved.) Skipped when the pan would be tiny to avoid a
  // constant nudge as the user pans manually.
  $effect(() => {
    if (!selectedSeriesId) return;
    const anchor = nodeAnchorFor(selectedSeriesId);
    if (!anchor) return;
    const size = containerSize;
    if (size.width <= 0) return;
    const margin = 80;
    const outLeft = anchor.x < margin;
    const outRight = anchor.x > size.width - margin;
    const outTop = anchor.y < margin;
    const outBottom = anchor.y > size.height - margin;
    if (!(outLeft || outRight || outTop || outBottom)) return;
    const dx = size.width / 2 - anchor.x;
    const dy = size.height / 2 - anchor.y;
    untrack(() => canvasState.pan(dx, dy));
  });

  // ── Keyboard shortcuts ──────────────────────────────────────────────────

  // A single window-scoped handler because canvas nodes don't reliably keep
  // focus after selection (selecting via the popover, or from the URL,
  // doesn't route through the DOM focus system). Text-input targets are
  // skipped so typing in the search box doesn't trigger tree nav.
  $effect(() => {
    if (typeof window === "undefined") return;
    const listener = (e: KeyboardEvent): void => handleKey(e);
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  });

  function handleKey(e: KeyboardEvent): void {
    if (isEditableTarget(e.target)) return;
    if (canvasState.snapshot.helpOpen) {
      // Only Esc and ? are meaningful while the help overlay is up.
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
      // Esc unwinds one step at a time: focus scope → clear it; else
      // selection → clear it; else no-op.
      if (canvasState.snapshot.focusSubtreeId) {
        e.preventDefault();
        canvasState.clearFocusSubtree();
        return;
      }
      if (selectedSeriesId) {
        e.preventDefault();
        onSelect(null);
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
      const jump = activeSeriesId ?? firstFocusable(treeIndex);
      if (jump) onSelect(jump);
      return;
    }
    if (e.key === ".") {
      e.preventDefault();
      if (selectedSeriesId && onOpenActions) onOpenActions();
      return;
    }
    if (e.key === "Enter") {
      // Plan § 6.2: Enter on selected navigates to the timeline scoped to
      // this series (the popover is already visible on selection, so Enter
      // is the "click through" affordance). `.` remains the actions-menu
      // opener. No-op when nothing is selected.
      if (selectedSeriesId && onNavigateToTimeline) {
        e.preventDefault();
        onNavigateToTimeline(selectedSeriesId);
      }
      return;
    }
    if (e.key === "[") {
      e.preventDefault();
      if (selectedSeriesId) {
        const next = stepFrom(selectedSeriesId, "prev-sibling", treeIndex);
        if (next) onSelect(next);
      }
      return;
    }
    if (e.key === "]") {
      e.preventDefault();
      if (selectedSeriesId) {
        const next = stepFrom(selectedSeriesId, "next-sibling", treeIndex);
        if (next) onSelect(next);
      }
      return;
    }
    // Arrows: orientation-aware tree walk.
    const dir = resolveArrowKey(e.key, orientation);
    if (!dir) return;
    e.preventDefault();
    const fromId = selectedSeriesId ?? firstFocusable(treeIndex);
    if (!fromId) return;
    if (!selectedSeriesId) {
      onSelect(fromId);
      return;
    }
    const next = stepFrom(fromId, dir, treeIndex);
    if (next) onSelect(next);
  }

  function isEditableTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return true;
    if (target.isContentEditable) return true;
    return false;
  }

  function focusSearchInput(): void {
    if (!containerEl) return;
    // The filter component lives above the container; walk out to the
    // canvas root (parent element of container) and query from there.
    const canvasRoot = containerEl.closest(".ser-tree");
    const input = canvasRoot?.querySelector<HTMLInputElement>('input[type="search"]');
    input?.focus();
    input?.select();
  }

  function handleOrientationClick(): void {
    canvasState.cycleOrientation();
  }
</script>

<div class="ser-tree">
  <SeriesTreeToolbar
    {filters}
    {matchedCount}
    {totalCount}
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
    <SeriesTreeLegend />
    {#if canvasState.snapshot.focusSubtreeId}
      {@const focusedName = items.find((s) => s.id === canvasState.snapshot.focusSubtreeId)?.name}
      <span class="ser-tree__focus-chip" role="status">
        Focused: <strong>{focusedName ?? "series"}</strong>
        <button
          type="button"
          class="ser-tree__focus-chip-clear"
          onclick={() => canvasState.clearFocusSubtree()}
          aria-label="Clear focus scope">×</button
        >
      </span>
    {/if}
    {#if layout.droppedCycleEdges.length > 0}
      <span class="ser-tree__warning" role="status">
        {layout.droppedCycleEdges.length} series edge(s) dropped as cyclic.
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
        <g class="ser-tree__edges" aria-hidden="true">
          {#each layout.edges as edge (`${edge.sourceId}->${edge.targetId}`)}
            <SeriesEdge {edge} />
          {/each}
        </g>

        <g class="ser-tree__nodes">
          {#each layout.nodes as node (node.id)}
            <SeriesNode
              {node}
              label={nodeLabel(node)}
              counts={pendingLabel(node)}
              selected={isSelected(node)}
              active={isActive(node)}
              dim={isDim(node)}
              onClick={() => handleNodeClick(node)}
              onDoubleClick={() => handleNodeDoubleClick(node)}
              onContextMenu={(e) => handleNodeContextMenu(e, node)}
              onEnter={(e) => handleNodeEnter(e, node)}
              onMove={(e) => handleNodeMove(e, node)}
              onLeave={() => handleNodeLeave(node)}
            />
          {/each}
        </g>
      </g>
    </svg>

    {#if hoveredSeries}
      {@const s = hoveredSeries}
      {@const hover = canvasState.snapshot.hover}
      <div
        class="ser-tree__tooltip"
        role="tooltip"
        style:left="{hover.x + 12}px"
        style:top="{hover.y + 12}px"
      >
        <strong>{s.name}</strong>
        <span class="ser-tree__tooltip-status" data-status={s.status}>{s.status}</span>
        <div class="ser-tree__tooltip-counts">
          {s.pending_count} pending · {s.applied_count} applied{s.failed_count > 0
            ? ` · ${s.failed_count} failed`
            : ""}
        </div>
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
    {:else if layout.nodes.length === 0}
      <div class="ser-tree__empty">
        {#if items.length === 0}
          <h2>No series yet</h2>
          <p>Every connection starts with an implicit main branch. Create a series to fan out.</p>
          {#if onCreateSeries}
            <button type="button" class="ser-tree__empty-cta" onclick={onCreateSeries}>
              Create your first series
            </button>
          {/if}
        {:else}
          <h2>No series match filters</h2>
          <p>
            Clear a filter to widen the results.
            <button
              type="button"
              class="ser-tree__empty-link"
              onclick={() => canvasState.clearFilters()}>Clear filters</button
            >
          </p>
        {/if}
      </div>
    {:else if matchedCount === 0}
      <div class="ser-tree__empty ser-tree__empty--overlay">
        <p>
          No series match filters.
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

  /* Toolbar, viewport-action buttons, orientation glyph, and zoom-scale
     readout are scoped inside SeriesTreeToolbar.svelte. */

  .ser-tree__hud {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
    padding: 0 0.25rem;
  }

  .ser-tree__warning {
    font-size: 0.6875rem;
    color: var(--series-warning);
    padding: 2px 8px;
    border: 1px solid var(--warning-border);
    background: color-mix(in oklab, var(--series-warning) 6%, var(--surface));
    border-radius: 999px;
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

  /* Live-refresh: when bounds shift because of an inbound event (add /
     archive / merge), let the viewport transform ease into the new shape
     for one frame-burst instead of teleporting. Only active while the
     `reflowing` flag is up — pan/zoom paths never see the transition. */
  .ser-tree__viewport-g--reflowing {
    transition: transform 200ms ease-in-out;
  }

  /* Edge and node styling are scoped inside SeriesEdge.svelte and
     SeriesNode.svelte so component boundaries carry their own paint. */

  .ser-tree__tooltip {
    position: absolute;
    z-index: 5;
    background: var(--surface);
    border: 1px solid var(--border-strong);
    box-shadow: var(--shadow-md);
    border-radius: 8px;
    padding: 6px 10px;
    font-size: 0.75rem;
    max-width: 260px;
    display: grid;
    gap: 3px;
    pointer-events: none;
  }

  .ser-tree__tooltip strong {
    color: var(--text-primary);
    font-weight: 600;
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

  .ser-tree__tooltip-status[data-status="active"] {
    color: var(--series-active);
    border-color: var(--series-active);
  }

  .ser-tree__tooltip-counts {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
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

  /* Respect the OS-level motion preference: keep the paint identical but
     land it instantly instead of easing. Applies to the reflow transition
     here; node hover / dim transitions live inside SeriesNode.svelte with
     their own reduced-motion guard. */
  @media (prefers-reduced-motion: reduce) {
    .ser-tree__viewport-g--reflowing {
      transition: none !important;
    }
  }
</style>
