import { describe, expect, it } from "vitest";
import type { MigrationSeriesResponse } from "#lib/api/types.ts";
import {
  createSeriesLanesViewState,
  deserializeLanesView,
  serializeLanesView,
  seriesMatchesLanesFilter,
} from "./series-lanes-view-state.svelte";
import type { LanesViewStorage } from "./series-lanes-view-state.svelte";

function memoryStorage(seed: unknown = null): LanesViewStorage & { written: unknown[] } {
  let current = seed;
  const written: unknown[] = [];
  return {
    written,
    read: () => current,
    write: (payload: unknown) => {
      current = payload;
      written.push(payload);
    },
  };
}

function series(
  overrides: Partial<MigrationSeriesResponse> & { id: string }
): MigrationSeriesResponse {
  return {
    workspace_id: "ws-1",
    connection_id: "conn-1",
    name: overrides.id,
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

describe("createSeriesLanesViewState", () => {
  it("seeds the active lane on first defaults call and never overrides", () => {
    const state = createSeriesLanesViewState({
      connectionId: "conn-1",
      storage: memoryStorage(),
      persistDebounceMs: 0,
    });
    expect(state.snapshot.visibleSeriesIds).toBeNull();
    state.ensureVisibleDefaults({ activeSeriesId: "main", rootSeriesId: "main" });
    expect([...state.snapshot.visibleSeriesIds!]).toEqual(["main"]);
    state.toggleSeriesVisibility("branch");
    state.ensureVisibleDefaults({ activeSeriesId: "main", rootSeriesId: "main" });
    expect([...state.snapshot.visibleSeriesIds!].sort()).toEqual(["branch", "main"]);
    state.dispose();
  });

  it("falls back to the root lane when no series is active", () => {
    const state = createSeriesLanesViewState({
      connectionId: "conn-1",
      storage: memoryStorage(),
      persistDebounceMs: 0,
    });
    state.ensureVisibleDefaults({ activeSeriesId: null, rootSeriesId: "root" });
    expect([...state.snapshot.visibleSeriesIds!]).toEqual(["root"]);
    state.dispose();
  });

  it("toggles, isolates, and restores visibility", () => {
    const state = createSeriesLanesViewState({
      connectionId: "conn-1",
      storage: memoryStorage(),
      persistDebounceMs: 0,
    });
    state.showAll(["a", "b"]);
    state.toggleSeriesVisibility("a");
    expect([...state.snapshot.visibleSeriesIds!]).toEqual(["b"]);
    state.showOnly("a");
    expect([...state.snapshot.visibleSeriesIds!]).toEqual(["a"]);
    state.ensureVisible("b");
    expect([...state.snapshot.visibleSeriesIds!].sort()).toEqual(["a", "b"]);
    state.dispose();
  });

  it("toggles isolate with restore and clears memory on manual change", () => {
    const state = createSeriesLanesViewState({
      connectionId: "conn-1",
      storage: memoryStorage(),
      persistDebounceMs: 0,
    });
    state.showAll(["a", "b"]);
    expect(state.isolatedTo()).toBeNull();
    state.toggleIsolate("a");
    expect([...state.snapshot.visibleSeriesIds!]).toEqual(["a"]);
    expect(state.isolatedTo()).toBe("a");
    state.toggleIsolate("a");
    expect([...state.snapshot.visibleSeriesIds!].sort()).toEqual(["a", "b"]);
    expect(state.isolatedTo()).toBeNull();
    // Manual checkbox change after an isolate drops the restore memory.
    state.toggleIsolate("a");
    state.toggleSeriesVisibility("b");
    expect(state.isolatedTo()).toBeNull();
    expect([...state.snapshot.visibleSeriesIds!].sort()).toEqual(["a", "b"]);
    state.dispose();
  });

  it("prunes the isolate memory alongside unknown series", () => {
    const state = createSeriesLanesViewState({
      connectionId: "conn-1",
      storage: memoryStorage(),
      persistDebounceMs: 0,
    });
    state.showAll(["a", "b"]);
    state.toggleIsolate("a");
    state.pruneUnknown(new Set(["a"]));
    expect(state.isolatedTo()).toBe("a");
    state.pruneUnknown(new Set(["c"]));
    expect(state.isolatedTo()).toBeNull();
    state.dispose();
  });

  it("prunes unknown series and stale migration selection", () => {
    const state = createSeriesLanesViewState({
      connectionId: "conn-1",
      storage: memoryStorage(),
      persistDebounceMs: 0,
    });
    state.showAll(["a", "gone"]);
    state.selectMigration("m-gone");
    state.pruneUnknown(new Set(["a"]));
    expect([...state.snapshot.visibleSeriesIds!]).toEqual(["a"]);
    state.pruneSelectedMigration(new Set(["m-1"]));
    expect(state.snapshot.selectedMigrationId).toBeNull();
    state.dispose();
  });

  it("round-trips filters through persistence", () => {
    const storage = memoryStorage();
    const state = createSeriesLanesViewState({
      connectionId: "conn-1",
      storage,
      persistDebounceMs: 0,
    });
    state.toggleStatus("archived");
    state.setSearch("Main");
    expect(storage.written).toHaveLength(2);
    const restored = deserializeLanesView(storage.written[1]);
    expect(restored?.filters?.search).toBe("main");
    expect([...(restored?.filters?.statuses ?? [])]).toEqual(["archived"]);
    expect(serializeLanesView(state.snapshot).search).toBe("main");
    state.dispose();
  });
});

describe("seriesMatchesLanesFilter", () => {
  it("matches on status inclusion and case-insensitive name search", () => {
    const row = series({ id: "s", name: "Feature Login", status: "active" });
    expect(seriesMatchesLanesFilter(row, { statuses: new Set(), search: "" })).toBe(true);
    expect(seriesMatchesLanesFilter(row, { statuses: new Set(["archived"]), search: "" })).toBe(
      false
    );
    expect(seriesMatchesLanesFilter(row, { statuses: new Set(), search: "login" })).toBe(true);
    expect(seriesMatchesLanesFilter(row, { statuses: new Set(), search: "zzz" })).toBe(false);
  });
});
