import type { MigrationSeriesResponse, MigrationSeriesStatus } from "#lib/api/types.ts";
import type {
  LayoutBounds,
  Orientation,
} from "#lib/components/migrations/series-tree/lane-layout.ts";

/**
 * View-layer state for the series tree canvas. Owns pan / zoom / fit-to-view,
 * filter chips + text search, and hover-tooltip identity.
 *
 * Deliberately does NOT own selection — the page continues to route selection
 * through `seriesState.selectSeries` so the detail aside and the timeline
 * filter stay coupled to one source of truth. Layout is likewise owned by the
 * canvas component (pure function of items + orientation), not by this store.
 */

export interface Viewport {
  scale: number;
  tx: number;
  ty: number;
}

export interface CanvasSize {
  width: number;
  height: number;
}

export interface SeriesTreeFilters {
  /** Empty set = "no chips active" = show everything (a chip flips on inclusion). */
  statuses: ReadonlySet<MigrationSeriesStatus>;
  hasPending: boolean;
  hasFailed: boolean;
  /** Lowercased at set time; matched with `.includes` against `series.name.toLowerCase()`. */
  search: string;
}

export interface HoverState {
  /**
   * Migration node id currently hovered, or null.
   *
   * Was `seriesId` before the migration-per-node canvas redesign
   * (plan/migrations/series-tree-canvas-redesign.md §5.4); renamed to
   * `nodeId` so the field name matches the identity the paint layer now
   * carries. Persistence rules unchanged: hover is ephemeral and never
   * survives a mount.
   */
  nodeId: string | null;
  /** Screen-space anchor for the tooltip. Container-relative pixels. */
  x: number;
  y: number;
}

export interface CanvasSnapshot {
  viewport: Viewport;
  size: CanvasSize;
  filters: SeriesTreeFilters;
  hover: HoverState;
  orientation: Orientation;
  /** True while the ? shortcuts help overlay is open. */
  helpOpen: boolean;
  /**
   * When set, every lane other than this one is dimmed. Ephemeral —
   * not persisted; right-clicking a lane header or migration node sets
   * it to the lane, right-clicking the background or pressing Esc
   * clears it. Replaces the ancestor+descendant "focus subtree" the
   * old series-per-node canvas exposed; lanes are the atom now.
   */
  focusLaneId: string | null;
}

export interface CanvasStorage {
  read(): unknown;
  write(payload: unknown): void;
}

export interface CanvasStateOptions {
  connectionId: string;
  /** Optional storage adapter; browser default reads/writes sessionStorage keyed by connection. */
  storage?: CanvasStorage;
  /** Persist debounce (ms) — 0 = write on every mutation. Default 250. */
  persistDebounceMs?: number;
  /** Fit-to-view padding as a fraction of the smaller container axis. Default 0.08. */
  fitPadding?: number;
  /** Zoom clamp. Default [0.25, 4]. */
  minScale?: number;
  maxScale?: number;
}

export interface SeriesTreeCanvasState {
  readonly snapshot: CanvasSnapshot;
  setSize(size: CanvasSize): void;
  setBounds(bounds: LayoutBounds | null): void;
  fitToView(): void;
  resetZoom(): void;
  pan(dx: number, dy: number): void;
  /** Zoom by `factor`, anchoring the given container-relative point in place. */
  zoomAt(factor: number, anchorX: number, anchorY: number): void;
  setViewport(viewport: Viewport): void;
  toggleStatus(status: MigrationSeriesStatus): void;
  setStatuses(statuses: ReadonlySet<MigrationSeriesStatus>): void;
  setHasPending(v: boolean): void;
  setHasFailed(v: boolean): void;
  setSearch(text: string): void;
  clearFilters(): void;
  setHover(next: HoverState): void;
  clearHover(): void;
  setOrientation(orientation: Orientation): void;
  /** Advance orientation TB → LR → BT → RL → TB. Bound to the `o` shortcut. */
  cycleOrientation(): void;
  setHelpOpen(open: boolean): void;
  toggleHelp(): void;
  setFocusLane(seriesId: string | null): void;
  clearFocusLane(): void;
  /**
   * Reset the viewport to defaults (scale 1, tx 0, ty 0) and flush the
   * persisted snapshot so a following mount doesn't restore the stale
   * viewport. Filter / orientation state is left intact — they aren't
   * tied to schema shape. The auto-fit effect will re-fit on the next
   * `setSize` since the viewport is back at defaults.
   */
  resetViewportForSchemaChange(): void;
  /** Pure filter predicate — exposed so the canvas can class:opacity=dim without duplicating logic. */
  matchesFilter(series: MigrationSeriesResponse): boolean;
  dispose(): void;
}

const DEFAULT_VIEWPORT: Viewport = { scale: 1, tx: 0, ty: 0 };
const DEFAULT_HOVER: HoverState = { nodeId: null, x: 0, y: 0 };

function defaultFilters(): SeriesTreeFilters {
  return { statuses: new Set(), hasPending: false, hasFailed: false, search: "" };
}

export function storageKey(connectionId: string): string {
  return `series-tree-view/${connectionId}`;
}

/**
 * sessionStorage-backed adapter. Falls back to a no-op on SSR (no window) or
 * when access throws (private mode / disabled site data).
 */
export function browserSessionStorage(connectionId: string): CanvasStorage {
  const key = storageKey(connectionId);
  return {
    read() {
      if (typeof window === "undefined") return null;
      try {
        const raw = window.sessionStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    },
    write(payload) {
      if (typeof window === "undefined") return;
      try {
        window.sessionStorage.setItem(key, JSON.stringify(payload));
      } catch {
        // Ignore quota / access errors — the store falls back to in-memory.
      }
    },
  };
}

// ── Pure math (exported for unit tests) ──────────────────────────────────────

/**
 * Compute the viewport that fits `bounds` into `size` with `padding` margin.
 * Never enlarges beyond `maxScale` (a small tree shouldn't zoom in past 100 %
 * of natural size unless the caller opts in).
 */
export function computeFit(
  bounds: LayoutBounds,
  size: CanvasSize,
  padding: number,
  minScale: number,
  maxScale: number
): Viewport {
  const boundsW = Math.max(1, bounds.maxX - bounds.minX);
  const boundsH = Math.max(1, bounds.maxY - bounds.minY);
  if (size.width <= 0 || size.height <= 0) return DEFAULT_VIEWPORT;
  const padPx = Math.min(size.width, size.height) * padding;
  const usableW = Math.max(1, size.width - padPx * 2);
  const usableH = Math.max(1, size.height - padPx * 2);
  const rawScale = Math.min(usableW / boundsW, usableH / boundsH, 1);
  const scale = clamp(rawScale, minScale, maxScale);
  const tx = (size.width - boundsW * scale) / 2 - bounds.minX * scale;
  const ty = (size.height - boundsH * scale) / 2 - bounds.minY * scale;
  return { scale, tx, ty };
}

/**
 * Zoom `viewport` by `factor` so the container-relative point `(ax, ay)` maps
 * to the same content point before and after. Clamps scale to
 * `[minScale, maxScale]`; when the clamp bites, no translation change is
 * applied so the viewport still moves consistently with the requested factor.
 */
export function zoomViewportAt(
  viewport: Viewport,
  factor: number,
  ax: number,
  ay: number,
  minScale: number,
  maxScale: number
): Viewport {
  const rawScale = viewport.scale * factor;
  const scale = clamp(rawScale, minScale, maxScale);
  const applied = scale / viewport.scale;
  const tx = ax - (ax - viewport.tx) * applied;
  const ty = ay - (ay - viewport.ty) * applied;
  return { scale, tx, ty };
}

/**
 * Clamp a viewport so at least a small portion of the content stays visible
 * inside `size`. Prevents "lost the tree" panning where the content is entirely
 * off-screen. `minVisible` = pixels of content that must remain in view.
 */
export function clampViewport(
  viewport: Viewport,
  bounds: LayoutBounds | null,
  size: CanvasSize,
  minVisible = 40
): Viewport {
  if (!bounds || size.width <= 0 || size.height <= 0) return viewport;
  const scale = viewport.scale;
  const contentLeft = bounds.minX * scale + viewport.tx;
  const contentRight = bounds.maxX * scale + viewport.tx;
  const contentTop = bounds.minY * scale + viewport.ty;
  const contentBottom = bounds.maxY * scale + viewport.ty;
  let tx = viewport.tx;
  let ty = viewport.ty;
  if (contentRight < minVisible) tx += minVisible - contentRight;
  if (contentLeft > size.width - minVisible) tx += size.width - minVisible - contentLeft;
  if (contentBottom < minVisible) ty += minVisible - contentBottom;
  if (contentTop > size.height - minVisible) ty += size.height - minVisible - contentTop;
  // Preserve identity on a no-op so downstream reactivity can bail out.
  if (tx === viewport.tx && ty === viewport.ty) return viewport;
  return { scale, tx, ty };
}

export function seriesMatchesFilter(
  series: MigrationSeriesResponse,
  filters: SeriesTreeFilters
): boolean {
  if (filters.statuses.size > 0 && !filters.statuses.has(series.status)) return false;
  if (filters.hasPending && series.pending_count <= 0) return false;
  if (filters.hasFailed && series.failed_count <= 0) return false;
  if (filters.search && !series.name.toLowerCase().includes(filters.search)) return false;
  return true;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

// ── Persistence shape (versioned so a shape change doesn't crash old sessions) ─

interface PersistedShape {
  v: 2;
  viewport: Viewport;
  filters: {
    statuses: MigrationSeriesStatus[];
    hasPending: boolean;
    hasFailed: boolean;
    search: string;
  };
  orientation: Orientation;
}

const VALID_STATUSES: ReadonlySet<MigrationSeriesStatus> = new Set([
  "active",
  "archived",
  "merged",
  "abandoned",
]);

const VALID_ORIENTATIONS: ReadonlySet<Orientation> = new Set(["TB", "BT", "LR", "RL"]);

export function serializeSnapshot(snapshot: CanvasSnapshot): PersistedShape {
  return {
    v: 2,
    viewport: snapshot.viewport,
    filters: {
      statuses: [...snapshot.filters.statuses],
      hasPending: snapshot.filters.hasPending,
      hasFailed: snapshot.filters.hasFailed,
      search: snapshot.filters.search,
    },
    orientation: snapshot.orientation,
  };
}

export function deserializeSnapshot(
  raw: unknown
): Partial<Pick<CanvasSnapshot, "viewport" | "filters" | "orientation">> | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  // v1 payloads pre-date orientation; keep reading them so an in-flight
  // session upgrade doesn't blow away viewport + filters.
  if (r.v !== 1 && r.v !== 2) return null;

  const viewport = readViewport(r.viewport);
  const filters = readFilters(r.filters);
  const orientation = r.v === 2 ? readOrientation(r.orientation) : null;
  if (!viewport && !filters && !orientation) return null;
  const out: Partial<Pick<CanvasSnapshot, "viewport" | "filters" | "orientation">> = {};
  if (viewport) out.viewport = viewport;
  if (filters) out.filters = filters;
  if (orientation) out.orientation = orientation;
  return out;
}

function readOrientation(raw: unknown): Orientation | null {
  if (typeof raw !== "string") return null;
  if (VALID_ORIENTATIONS.has(raw as Orientation)) return raw as Orientation;
  return null;
}

function readViewport(raw: unknown): Viewport | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const scale = typeof r.scale === "number" ? r.scale : null;
  const tx = typeof r.tx === "number" ? r.tx : null;
  const ty = typeof r.ty === "number" ? r.ty : null;
  if (scale === null || tx === null || ty === null) return null;
  if (!Number.isFinite(scale) || !Number.isFinite(tx) || !Number.isFinite(ty)) return null;
  return { scale, tx, ty };
}

function readFilters(raw: unknown): SeriesTreeFilters | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const statusesRaw = Array.isArray(r.statuses) ? r.statuses : [];
  // Plain Set: filters live inside the immutable-snapshot pattern (whole
  // snapshot replaced on mutation), so SvelteSet tracking isn't needed.
  // eslint-disable-next-line svelte/prefer-svelte-reactivity
  const statuses = new Set<MigrationSeriesStatus>();
  for (const s of statusesRaw) {
    if (typeof s === "string" && VALID_STATUSES.has(s as MigrationSeriesStatus)) {
      statuses.add(s as MigrationSeriesStatus);
    }
  }
  return {
    statuses,
    hasPending: r.hasPending === true,
    hasFailed: r.hasFailed === true,
    search: typeof r.search === "string" ? r.search.toLowerCase() : "",
  };
}

// ── Factory ──────────────────────────────────────────────────────────────────

/**
 * Create the reactive canvas state for one connection. Restores viewport +
 * filter state from the session-scoped store synchronously so first paint
 * matches the state left when the user last visited.
 */
export function createSeriesTreeCanvasState(options: CanvasStateOptions): SeriesTreeCanvasState {
  const storage = options.storage ?? browserSessionStorage(options.connectionId);
  const persistDebounceMs = options.persistDebounceMs ?? 250;
  const fitPadding = options.fitPadding ?? 0.08;
  const minScale = options.minScale ?? 0.25;
  const maxScale = options.maxScale ?? 4;

  const restored = deserializeSnapshot(storage.read());

  let snapshot = $state<CanvasSnapshot>({
    viewport: restored?.viewport ?? DEFAULT_VIEWPORT,
    size: { width: 0, height: 0 },
    filters: restored?.filters ?? defaultFilters(),
    hover: DEFAULT_HOVER,
    orientation: restored?.orientation ?? "TB",
    helpOpen: false,
    focusLaneId: null,
  });

  // Bounds live outside the reactive snapshot: they're a layout output the
  // canvas hands us, not user-visible state, and they're compared for
  // equality on every clamp call — cheaper as a plain closure ref.
  let bounds: LayoutBounds | null = null;
  let disposed = false;

  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  function schedulePersist(): void {
    if (disposed) return;
    if (persistDebounceMs === 0) {
      storage.write(serializeSnapshot(snapshot));
      return;
    }
    if (persistTimer) clearTimeout(persistTimer);
    persistTimer = setTimeout(() => {
      persistTimer = null;
      if (!disposed) storage.write(serializeSnapshot(snapshot));
    }, persistDebounceMs);
  }

  function setSize(size: CanvasSize): void {
    if (disposed) return;
    if (size.width === snapshot.size.width && size.height === snapshot.size.height) return;
    snapshot = { ...snapshot, size };
    // Re-clamp on resize so shrinking the container can't leave content lost.
    const clamped = clampViewport(snapshot.viewport, bounds, size);
    if (clamped !== snapshot.viewport) {
      snapshot = { ...snapshot, viewport: clamped };
    }
  }

  function setBounds(next: LayoutBounds | null): void {
    if (disposed) return;
    bounds = next;
  }

  function fitToView(): void {
    if (disposed) return;
    if (!bounds || snapshot.size.width <= 0 || snapshot.size.height <= 0) return;
    const viewport = computeFit(bounds, snapshot.size, fitPadding, minScale, maxScale);
    snapshot = { ...snapshot, viewport };
    schedulePersist();
  }

  function resetZoom(): void {
    if (disposed) return;
    snapshot = { ...snapshot, viewport: { ...snapshot.viewport, scale: 1 } };
    schedulePersist();
  }

  function pan(dx: number, dy: number): void {
    if (disposed) return;
    const nextViewport = {
      scale: snapshot.viewport.scale,
      tx: snapshot.viewport.tx + dx,
      ty: snapshot.viewport.ty + dy,
    };
    const clamped = clampViewport(nextViewport, bounds, snapshot.size);
    snapshot = { ...snapshot, viewport: clamped };
    schedulePersist();
  }

  function zoomAt(factor: number, anchorX: number, anchorY: number): void {
    if (disposed) return;
    const zoomed = zoomViewportAt(snapshot.viewport, factor, anchorX, anchorY, minScale, maxScale);
    const clamped = clampViewport(zoomed, bounds, snapshot.size);
    snapshot = { ...snapshot, viewport: clamped };
    schedulePersist();
  }

  function setViewport(viewport: Viewport): void {
    if (disposed) return;
    const clamped = clampViewport(viewport, bounds, snapshot.size);
    snapshot = { ...snapshot, viewport: clamped };
    schedulePersist();
  }

  function toggleStatus(status: MigrationSeriesStatus): void {
    if (disposed) return;
    // Plain Set: the snapshot is reactive as a whole (`{ ...snapshot, filters: … }`),
    // so the Set is treated as immutable — SvelteSet's per-key tracking would add
    // overhead the immutable-snapshot pattern doesn't need.
    // eslint-disable-next-line svelte/prefer-svelte-reactivity
    const next = new Set(snapshot.filters.statuses);
    if (next.has(status)) next.delete(status);
    else next.add(status);
    snapshot = { ...snapshot, filters: { ...snapshot.filters, statuses: next } };
    schedulePersist();
  }

  function setStatuses(statuses: ReadonlySet<MigrationSeriesStatus>): void {
    if (disposed) return;
    snapshot = {
      ...snapshot,
      // Copy for the same immutable-snapshot reason as toggleStatus above.
      // eslint-disable-next-line svelte/prefer-svelte-reactivity
      filters: { ...snapshot.filters, statuses: new Set(statuses) },
    };
    schedulePersist();
  }

  function setHasPending(v: boolean): void {
    if (disposed) return;
    snapshot = { ...snapshot, filters: { ...snapshot.filters, hasPending: v } };
    schedulePersist();
  }

  function setHasFailed(v: boolean): void {
    if (disposed) return;
    snapshot = { ...snapshot, filters: { ...snapshot.filters, hasFailed: v } };
    schedulePersist();
  }

  function setSearch(text: string): void {
    if (disposed) return;
    snapshot = {
      ...snapshot,
      filters: { ...snapshot.filters, search: text.toLowerCase() },
    };
    schedulePersist();
  }

  function clearFilters(): void {
    if (disposed) return;
    snapshot = { ...snapshot, filters: defaultFilters() };
    schedulePersist();
  }

  function setHover(next: HoverState): void {
    if (disposed) return;
    if (
      snapshot.hover.nodeId === next.nodeId &&
      snapshot.hover.x === next.x &&
      snapshot.hover.y === next.y
    ) {
      return;
    }
    // Hover state deliberately does NOT persist — it's ephemeral pointer state.
    snapshot = { ...snapshot, hover: next };
  }

  function clearHover(): void {
    if (disposed) return;
    if (snapshot.hover.nodeId === null) return;
    snapshot = { ...snapshot, hover: DEFAULT_HOVER };
  }

  function setOrientation(orientation: Orientation): void {
    if (disposed) return;
    if (snapshot.orientation === orientation) return;
    snapshot = { ...snapshot, orientation };
    schedulePersist();
  }

  function cycleOrientation(): void {
    // TB → LR → BT → RL → TB — walks the four states in a consistent circle
    // (rotating 90° each press) so the `o` key feels predictable.
    const order: Orientation[] = ["TB", "LR", "BT", "RL"];
    const idx = order.indexOf(snapshot.orientation);
    setOrientation(order[(idx + 1) % order.length]);
  }

  function setHelpOpen(open: boolean): void {
    if (disposed) return;
    if (snapshot.helpOpen === open) return;
    // helpOpen is ephemeral UI, not persisted — the overlay should not
    // reappear on a fresh mount just because the user closed it mid-session.
    snapshot = { ...snapshot, helpOpen: open };
  }

  function toggleHelp(): void {
    setHelpOpen(!snapshot.helpOpen);
  }

  function setFocusLane(seriesId: string | null): void {
    if (disposed) return;
    if (snapshot.focusLaneId === seriesId) return;
    // Not persisted — focus scope is a per-interaction hint the user
    // sets fresh each time they want to trim the visible topology.
    snapshot = { ...snapshot, focusLaneId: seriesId };
  }

  function clearFocusLane(): void {
    setFocusLane(null);
  }

  function resetViewportForSchemaChange(): void {
    if (disposed) return;
    // Reset in-memory viewport back to defaults so the next `setSize` /
    // layout arrival triggers the auto-fit path.
    snapshot = { ...snapshot, viewport: DEFAULT_VIEWPORT };
    // Also flush the persisted snapshot now so a route re-mount doesn't
    // restore the pre-change viewport from sessionStorage.
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    storage.write(serializeSnapshot(snapshot));
  }

  function matchesFilter(series: MigrationSeriesResponse): boolean {
    return seriesMatchesFilter(series, snapshot.filters);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    if (persistTimer) {
      clearTimeout(persistTimer);
      persistTimer = null;
      // Flush pending write so a rapid mount/unmount doesn't lose state.
      storage.write(serializeSnapshot(snapshot));
    }
  }

  return {
    get snapshot() {
      return snapshot;
    },
    setSize,
    setBounds,
    fitToView,
    resetZoom,
    pan,
    zoomAt,
    setViewport,
    toggleStatus,
    setStatuses,
    setHasPending,
    setHasFailed,
    setSearch,
    clearFilters,
    setHover,
    clearHover,
    setOrientation,
    cycleOrientation,
    setHelpOpen,
    toggleHelp,
    setFocusLane,
    clearFocusLane,
    resetViewportForSchemaChange,
    matchesFilter,
    dispose,
  };
}
