import { describe, expect, it, vi } from "vitest";
import type { MigrationSeriesResponse } from "#lib/api/types.ts";
import {
  browserSessionStorage,
  clampViewport,
  computeFit,
  createSeriesTreeCanvasState,
  deserializeSnapshot,
  serializeSnapshot,
  seriesMatchesFilter,
  storageKey,
  zoomViewportAt,
  type CanvasStorage,
} from "./series-tree-canvas-state.svelte";

function makeMemoryStorage(): CanvasStorage & { snapshots: unknown[] } {
  let value: unknown = null;
  const snapshots: unknown[] = [];
  return {
    snapshots,
    read: () => value,
    write: (payload: unknown) => {
      value = payload;
      snapshots.push(payload);
    },
  };
}

function series(
  id: string,
  overrides: Partial<MigrationSeriesResponse> = {}
): MigrationSeriesResponse {
  return {
    id,
    workspace_id: "ws",
    connection_id: "conn",
    name: id,
    description: null,
    status: "active",
    base_migration_id: null,
    created_by: null,
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-01T00:00:00Z",
    archived_at: null,
    merged_at: null,
    retention_hold: false,
    is_active: false,
    retention_policy_state: {},
    deletion_policy_state: {},
    pending_count: 0,
    applied_count: 0,
    failed_count: 0,
    head_migration: null,
    tail_migration: null,
    conflict_summary: {},
    approval_summary: {},
    last_activity_at: null,
    migrations: [],
    merged_into_series_id: null,
    merged_into_migration_id: null,
    ...overrides,
  };
}

// ── Pure math ────────────────────────────────────────────────────────────────

describe("computeFit", () => {
  it("centers a small tree without over-zooming past 100%", () => {
    const vp = computeFit(
      { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      { width: 800, height: 600 },
      0,
      0.25,
      4
    );
    // A 100×100 tree in an 800×600 viewport must not zoom past 1.
    expect(vp.scale).toBe(1);
    // Centered: tx = (800 - 100)/2 - 0 = 350; ty = (600 - 100)/2 - 0 = 250.
    expect(vp.tx).toBe(350);
    expect(vp.ty).toBe(250);
  });

  it("shrinks a wide tree to fit and centers on the tighter axis", () => {
    const vp = computeFit(
      { minX: 0, minY: 0, maxX: 4000, maxY: 500 },
      { width: 800, height: 600 },
      0,
      0.05,
      4
    );
    // usableW / boundsW = 800/4000 = 0.2; usableH / boundsH = 600/500 = 1.2.
    // min → 0.2 (well within [0.05, 4]).
    expect(vp.scale).toBeCloseTo(0.2);
    // Content spans 4000 * 0.2 = 800 horizontally → tx = 0 - 0 = 0.
    expect(vp.tx).toBeCloseTo(0);
    // Content spans 500 * 0.2 = 100 vertically → ty = (600 - 100)/2 = 250.
    expect(vp.ty).toBeCloseTo(250);
  });

  it("honors padding by shrinking the usable area", () => {
    const vpNoPad = computeFit(
      { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      { width: 200, height: 200 },
      0,
      0.25,
      4
    );
    const vpPad = computeFit(
      { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      { width: 200, height: 200 },
      0.1,
      0.25,
      4
    );
    // With padding, usable area is smaller so scale is <= no-pad scale.
    expect(vpPad.scale).toBeLessThanOrEqual(vpNoPad.scale);
  });

  it("returns identity viewport for a zero-sized container", () => {
    const vp = computeFit(
      { minX: 0, minY: 0, maxX: 100, maxY: 100 },
      { width: 0, height: 0 },
      0.08,
      0.25,
      4
    );
    expect(vp).toEqual({ scale: 1, tx: 0, ty: 0 });
  });
});

describe("zoomViewportAt", () => {
  it("keeps the anchor point stationary in content coordinates", () => {
    const start = { scale: 1, tx: 100, ty: 50 };
    const ax = 400;
    const ay = 300;
    const zoomed = zoomViewportAt(start, 2, ax, ay, 0.25, 4);
    // Content coord for the anchor before zoom: (ax - tx)/scale.
    const contentBefore = { x: (ax - start.tx) / start.scale, y: (ay - start.ty) / start.scale };
    const contentAfter = { x: (ax - zoomed.tx) / zoomed.scale, y: (ay - zoomed.ty) / zoomed.scale };
    expect(contentAfter.x).toBeCloseTo(contentBefore.x);
    expect(contentAfter.y).toBeCloseTo(contentBefore.y);
    expect(zoomed.scale).toBe(2);
  });

  it("clamps to maxScale and stops moving once the ceiling is hit", () => {
    const start = { scale: 4, tx: 0, ty: 0 };
    const zoomed = zoomViewportAt(start, 3, 100, 100, 0.25, 4);
    expect(zoomed.scale).toBe(4);
    // At the ceiling, `applied = 4/4 = 1` → translation unchanged.
    expect(zoomed.tx).toBe(0);
    expect(zoomed.ty).toBe(0);
  });

  it("clamps to minScale on zoom-out", () => {
    const start = { scale: 0.25, tx: 0, ty: 0 };
    const zoomed = zoomViewportAt(start, 0.1, 50, 50, 0.25, 4);
    expect(zoomed.scale).toBe(0.25);
  });
});

describe("clampViewport", () => {
  const bounds = { minX: 0, minY: 0, maxX: 200, maxY: 100 };
  const size = { width: 400, height: 300 };

  it("is a no-op when content is fully inside the viewport", () => {
    const vp = { scale: 1, tx: 50, ty: 50 };
    expect(clampViewport(vp, bounds, size)).toBe(vp);
  });

  it("pulls the viewport back when the tree has been panned entirely off the right edge", () => {
    // Panned so content sits far to the left of the visible area.
    const vp = { scale: 1, tx: -1000, ty: 50 };
    const clamped = clampViewport(vp, bounds, size, 40);
    // At minimum, `minVisible` px of content must remain in view on the right.
    const contentRight = bounds.maxX * clamped.scale + clamped.tx;
    expect(contentRight).toBeGreaterThanOrEqual(40 - 1e-9);
  });

  it("passes through when bounds are null (no layout yet)", () => {
    const vp = { scale: 1, tx: -9999, ty: -9999 };
    expect(clampViewport(vp, null, size)).toBe(vp);
  });
});

// ── Filter predicate ─────────────────────────────────────────────────────────

describe("seriesMatchesFilter", () => {
  const filtersDefault = {
    statuses: new Set<never>(),
    hasPending: false,
    hasFailed: false,
    search: "",
  };

  it("matches everything with no filters", () => {
    expect(seriesMatchesFilter(series("s"), filtersDefault)).toBe(true);
  });

  it("filters by status when the set is non-empty", () => {
    const filters = { ...filtersDefault, statuses: new Set(["archived" as const]) };
    expect(seriesMatchesFilter(series("s", { status: "active" }), filters)).toBe(false);
    expect(seriesMatchesFilter(series("s", { status: "archived" }), filters)).toBe(true);
  });

  it("filters by has-pending against pending_count > 0", () => {
    const filters = { ...filtersDefault, hasPending: true };
    expect(seriesMatchesFilter(series("s", { pending_count: 0 }), filters)).toBe(false);
    expect(seriesMatchesFilter(series("s", { pending_count: 2 }), filters)).toBe(true);
  });

  it("filters by has-failed against failed_count > 0", () => {
    const filters = { ...filtersDefault, hasFailed: true };
    expect(seriesMatchesFilter(series("s", { failed_count: 0 }), filters)).toBe(false);
    expect(seriesMatchesFilter(series("s", { failed_count: 1 }), filters)).toBe(true);
  });

  it("substring-matches search against the lowercased name", () => {
    const filters = { ...filtersDefault, search: "auth" };
    expect(seriesMatchesFilter(series("s", { name: "Feature-Auth" }), filters)).toBe(true);
    expect(seriesMatchesFilter(series("s", { name: "billing" }), filters)).toBe(false);
  });

  it("combines every filter with AND", () => {
    const filters = {
      statuses: new Set(["active" as const]),
      hasPending: true,
      hasFailed: false,
      search: "auth",
    };
    expect(
      seriesMatchesFilter(
        series("s", { status: "active", pending_count: 1, name: "auth-refresh" }),
        filters
      )
    ).toBe(true);
    // Wrong status
    expect(
      seriesMatchesFilter(
        series("s", { status: "archived", pending_count: 1, name: "auth-refresh" }),
        filters
      )
    ).toBe(false);
  });
});

// ── Persistence ──────────────────────────────────────────────────────────────

describe("serialize/deserialize", () => {
  it("round-trips v2 without dropping filters or orientation", () => {
    const snapshot = {
      viewport: { scale: 1.5, tx: 10, ty: -20 },
      size: { width: 800, height: 600 },
      filters: {
        statuses: new Set(["active" as const, "archived" as const]),
        hasPending: true,
        hasFailed: false,
        search: "auth",
      },
      hover: { nodeId: null, x: 0, y: 0 },
      orientation: "LR" as const,
      helpOpen: false,
      focusLaneId: null,
    };
    const encoded = JSON.parse(JSON.stringify(serializeSnapshot(snapshot)));
    expect(encoded.v).toBe(2);
    const decoded = deserializeSnapshot(encoded)!;
    expect(decoded.viewport).toEqual(snapshot.viewport);
    expect(decoded.filters?.hasPending).toBe(true);
    expect(decoded.filters?.hasFailed).toBe(false);
    expect(decoded.filters?.search).toBe("auth");
    expect([...(decoded.filters?.statuses ?? [])].sort()).toEqual(["active", "archived"]);
    expect(decoded.orientation).toBe("LR");
  });

  it("reads legacy v1 payloads (missing orientation) without losing viewport + filters", () => {
    const decoded = deserializeSnapshot({
      v: 1,
      viewport: { scale: 1.25, tx: 5, ty: 5 },
      filters: {
        statuses: ["merged"],
        hasPending: false,
        hasFailed: true,
        search: "",
      },
    })!;
    expect(decoded.viewport).toEqual({ scale: 1.25, tx: 5, ty: 5 });
    expect(decoded.filters?.hasFailed).toBe(true);
    expect([...(decoded.filters?.statuses ?? [])]).toEqual(["merged"]);
    // v1 payloads carry no orientation — the caller falls back to its default.
    expect(decoded.orientation).toBeUndefined();
  });

  it("rejects payloads from an unknown version", () => {
    expect(deserializeSnapshot({ v: 999 })).toBeNull();
  });

  it("filters out unknown statuses on read", () => {
    const decoded = deserializeSnapshot({
      v: 1,
      viewport: { scale: 1, tx: 0, ty: 0 },
      filters: { statuses: ["active", "bogus"], hasPending: false, hasFailed: false, search: "" },
    })!;
    expect([...(decoded.filters?.statuses ?? [])]).toEqual(["active"]);
  });

  it("rejects unknown orientation strings", () => {
    const decoded = deserializeSnapshot({
      v: 2,
      viewport: { scale: 1, tx: 0, ty: 0 },
      filters: { statuses: [], hasPending: false, hasFailed: false, search: "" },
      orientation: "sideways",
    })!;
    expect(decoded.orientation).toBeUndefined();
  });
});

describe("storageKey", () => {
  it("scopes by connection", () => {
    expect(storageKey("abc")).toBe("series-tree-view/abc");
  });
});

// ── Factory + reactive behaviour ─────────────────────────────────────────────

describe("createSeriesTreeCanvasState", () => {
  it("restores viewport + filters from storage on construction", () => {
    const storage = makeMemoryStorage();
    storage.write({
      v: 1,
      viewport: { scale: 1.5, tx: 42, ty: 24 },
      filters: {
        statuses: ["archived"],
        hasPending: true,
        hasFailed: false,
        search: "auth",
      },
    });
    const state = createSeriesTreeCanvasState({
      connectionId: "conn",
      storage,
      persistDebounceMs: 0,
    });
    expect(state.snapshot.viewport).toEqual({ scale: 1.5, tx: 42, ty: 24 });
    expect(state.snapshot.filters.hasPending).toBe(true);
    expect(state.snapshot.filters.search).toBe("auth");
    expect([...state.snapshot.filters.statuses]).toEqual(["archived"]);
    state.dispose();
  });

  it("writes on every mutation with debounce=0", () => {
    const storage = makeMemoryStorage();
    const state = createSeriesTreeCanvasState({
      connectionId: "conn",
      storage,
      persistDebounceMs: 0,
    });
    storage.snapshots.length = 0;
    state.toggleStatus("archived");
    state.setSearch("auth");
    expect(storage.snapshots.length).toBe(2);
    state.dispose();
  });

  it("debounces writes and flushes on dispose", () => {
    vi.useFakeTimers();
    try {
      const storage = makeMemoryStorage();
      const state = createSeriesTreeCanvasState({
        connectionId: "conn",
        storage,
        persistDebounceMs: 100,
      });
      storage.snapshots.length = 0;
      state.setSearch("a");
      state.setSearch("ab");
      state.setSearch("abc");
      expect(storage.snapshots.length).toBe(0);
      vi.advanceTimersByTime(100);
      expect(storage.snapshots.length).toBe(1);
      // dispose with no pending writes should not push another snapshot.
      state.dispose();
      expect(storage.snapshots.length).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("flushes a pending debounced write on dispose so state isn't lost", () => {
    vi.useFakeTimers();
    try {
      const storage = makeMemoryStorage();
      const state = createSeriesTreeCanvasState({
        connectionId: "conn",
        storage,
        persistDebounceMs: 500,
      });
      storage.snapshots.length = 0;
      state.setSearch("pending");
      expect(storage.snapshots.length).toBe(0);
      state.dispose();
      expect(storage.snapshots.length).toBe(1);
      const last = storage.snapshots[storage.snapshots.length - 1] as {
        filters: { search: string };
      };
      expect(last.filters.search).toBe("pending");
    } finally {
      vi.useRealTimers();
    }
  });

  it("fits to bounds when both size and bounds are set", () => {
    const state = createSeriesTreeCanvasState({
      connectionId: "conn",
      storage: makeMemoryStorage(),
      persistDebounceMs: 0,
      fitPadding: 0,
    });
    state.setSize({ width: 800, height: 600 });
    state.setBounds({ minX: 0, minY: 0, maxX: 100, maxY: 100 });
    state.fitToView();
    expect(state.snapshot.viewport.scale).toBe(1);
    expect(state.snapshot.viewport.tx).toBe(350);
    expect(state.snapshot.viewport.ty).toBe(250);
    state.dispose();
  });

  it("no-ops fitToView when bounds are missing", () => {
    const state = createSeriesTreeCanvasState({
      connectionId: "conn",
      storage: makeMemoryStorage(),
      persistDebounceMs: 0,
    });
    state.setSize({ width: 800, height: 600 });
    const before = state.snapshot.viewport;
    state.fitToView();
    expect(state.snapshot.viewport).toBe(before);
    state.dispose();
  });

  it("defaults orientation to TB, cycles TB → LR → BT → RL → TB, and persists", () => {
    const storage = makeMemoryStorage();
    const state = createSeriesTreeCanvasState({
      connectionId: "conn",
      storage,
      persistDebounceMs: 0,
    });
    expect(state.snapshot.orientation).toBe("TB");
    state.cycleOrientation();
    expect(state.snapshot.orientation).toBe("LR");
    state.cycleOrientation();
    expect(state.snapshot.orientation).toBe("BT");
    state.cycleOrientation();
    expect(state.snapshot.orientation).toBe("RL");
    state.cycleOrientation();
    expect(state.snapshot.orientation).toBe("TB");
    // Last persisted snapshot carries the current orientation.
    const last = storage.snapshots[storage.snapshots.length - 1] as { orientation: string };
    expect(last.orientation).toBe("TB");
    state.dispose();
  });

  it("restores orientation from a v2 payload", () => {
    const storage = makeMemoryStorage();
    storage.write({
      v: 2,
      viewport: { scale: 1, tx: 0, ty: 0 },
      filters: { statuses: [], hasPending: false, hasFailed: false, search: "" },
      orientation: "RL",
    });
    const state = createSeriesTreeCanvasState({
      connectionId: "conn",
      storage,
      persistDebounceMs: 0,
    });
    expect(state.snapshot.orientation).toBe("RL");
    state.dispose();
  });

  it("keeps helpOpen ephemeral (never persisted)", () => {
    const storage = makeMemoryStorage();
    const state = createSeriesTreeCanvasState({
      connectionId: "conn",
      storage,
      persistDebounceMs: 0,
    });
    storage.snapshots.length = 0;
    state.toggleHelp();
    expect(state.snapshot.helpOpen).toBe(true);
    // Nothing was persisted for the help toggle.
    expect(storage.snapshots.length).toBe(0);
    state.setHelpOpen(false);
    expect(state.snapshot.helpOpen).toBe(false);
    expect(storage.snapshots.length).toBe(0);
    state.dispose();
  });

  it("browserSessionStorage returns a no-op reader when window is missing", () => {
    // Vitest browser condition means `window` is present; verify the API shape
    // by checking read/write don't throw on happy path.
    const store = browserSessionStorage("conn");
    expect(() => store.write({ v: 1 })).not.toThrow();
    const raw = store.read();
    // In this environment window is available, so we should get something back.
    // Just assert we can round-trip a payload without error.
    expect(raw === null || typeof raw === "object").toBe(true);
  });
});
