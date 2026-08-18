import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationAffectedObject,
  MigrationConflictDiffResponse,
  MigrationConflictStrategy,
  MigrationExplainConflictsResponse,
  MigrationResponse,
  MigrationSplitResponse,
  MigrationSuggestRenameResolutionResponse,
  ResolveMigrationResponse,
} from "$lib/api/types";
import {
  createConflictPanelState,
  extractSchemaOptions,
  validateSplitGroups,
  type ConflictPanelFetchers,
  type SplitGroup,
} from "./conflict-panel-state.svelte";

function toReadonlySet<T>(items: T[]): ReadonlySet<T> {
  return new Set(items) as ReadonlySet<T>;
}

function makeDiffResponse(
  overrides: Partial<MigrationConflictDiffResponse> = {}
): MigrationConflictDiffResponse {
  return {
    contract: "migration_conflict_diff.v1",
    migration_id: "mig-1",
    connection_id: "conn-1",
    series_id: "series-1",
    projection_complete: true,
    unsupported_sql_fragments: [],
    before_live_object_summary: {},
    incoming_projected_object_summary: {},
    pending_projected_object_summary: {},
    final_projected_object_if_applied_in_current_order: {},
    conflicts_by_object: [],
    sql_preview: {},
    recommended_actions: [],
    ...overrides,
  };
}

function makeExplainResponse(
  overrides: Partial<MigrationExplainConflictsResponse> = {}
): MigrationExplainConflictsResponse {
  return {
    contract: "migration_conflict_ai_explanation.v1",
    migration_id: "mig-1",
    connection_id: "conn-1",
    advisory: {
      summary: "Column conflict",
      explanation: "Two migrations modify the same column",
      recommended_resolution: "Rebase",
    },
    safety: { risk_level: "normal", concerns: [] },
    ...overrides,
  };
}

function makeRenameResponse(
  overrides: Partial<MigrationSuggestRenameResolutionResponse> = {}
): MigrationSuggestRenameResolutionResponse {
  return {
    contract: "migration_rename_resolution_suggestion.v1",
    migration_id: "mig-1",
    connection_id: "conn-1",
    suggestions: [
      { old_name: "users", new_name: "app_users", object_type: "table", sql: "ALTER TABLE..." },
    ],
    risks: [],
    required_approval: false,
    required_confirmation: false,
    auto_applied: false,
    ...overrides,
  };
}

function makeMigrationResponse(overrides: Partial<MigrationResponse> = {}): MigrationResponse {
  return {
    id: "mig-1",
    parent_id: null,
    series_id: null,
    connection_id: "conn-1",
    version: "20260101_000000",
    label: "Add users",
    applied: false,
    order_index: 1,
    status: "pending",
    created_at: "2026-01-01T00:00:00Z",
    ...overrides,
  };
}

function success<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function failure(status: number, detail: unknown): ApiFailure {
  return {
    ok: false,
    error: { error: "http_error", detail: detail as never, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function makeFetchers(overrides: Partial<ConflictPanelFetchers> = {}): ConflictPanelFetchers {
  return {
    conflictDiff: vi.fn().mockResolvedValue(success(makeDiffResponse())),
    explainConflicts: vi.fn().mockResolvedValue(success(makeExplainResponse())),
    suggestRenameResolution: vi.fn().mockResolvedValue(success(makeRenameResponse())),
    resolve: vi.fn().mockResolvedValue(success(makeMigrationResponse())),
    split: vi.fn().mockResolvedValue(
      success({
        contract: "migration_split.v1",
        original_migration_id: "mig-1",
        superseded_by_migration_ids: ["mig-2", "mig-3"],
        migrations: [makeMigrationResponse({ id: "mig-2" }), makeMigrationResponse({ id: "mig-3" })],
        idempotent_replay: false,
      } satisfies MigrationSplitResponse)
    ),
    ...overrides,
  };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

// ── extractSchemaOptions ──────────────────────────────────────────────

describe("extractSchemaOptions", () => {
  it("returns empty when all objects share one schema", () => {
    const objects: MigrationAffectedObject[] = [
      { kind: "table", name: "users", schema: "public" },
      { kind: "table", name: "posts", schema: "public" },
    ];
    expect(extractSchemaOptions(objects)).toEqual([]);
  });

  it("returns sorted schemas when objects span multiple schemas", () => {
    const objects: MigrationAffectedObject[] = [
      { kind: "table", name: "users", schema: "public" },
      { kind: "table", name: "logs", schema: "analytics" },
      { kind: "table", name: "events", schema: "public" },
    ];
    expect(extractSchemaOptions(objects)).toEqual(["analytics", "public"]);
  });

  it("ignores null/empty schema values", () => {
    const objects: MigrationAffectedObject[] = [
      { kind: "table", name: "users", schema: null },
      { kind: "table", name: "posts", schema: "" },
      { kind: "table", name: "logs", schema: "public" },
    ];
    expect(extractSchemaOptions(objects)).toEqual([]);
  });
});

// ── validateSplitGroups ───────────────────────────────────────────────

describe("validateSplitGroups", () => {
  it("valid when all statements assigned across 2+ groups", () => {
    const groups: SplitGroup[] = [
      { label: "A", statementIndexes: toReadonlySet([0, 1]) },
      { label: "B", statementIndexes: toReadonlySet([2]) },
    ];
    const result = validateSplitGroups(groups, 3);
    expect(result.valid).toBe(true);
    expect(result.unassignedStatements).toEqual([]);
    expect(result.emptyGroups).toEqual([]);
  });

  it("invalid when fewer than 2 groups", () => {
    const groups: SplitGroup[] = [
      { label: "A", statementIndexes: toReadonlySet([0, 1]) },
    ];
    const result = validateSplitGroups(groups, 2);
    expect(result.valid).toBe(false);
    expect(result.tooFewGroups).toBe(true);
  });

  it("reports unassigned statements", () => {
    const groups: SplitGroup[] = [
      { label: "A", statementIndexes: toReadonlySet([0]) },
      { label: "B", statementIndexes: toReadonlySet([2]) },
    ];
    const result = validateSplitGroups(groups, 4);
    expect(result.valid).toBe(false);
    expect(result.unassignedStatements).toEqual([1, 3]);
  });

  it("reports empty groups", () => {
    const groups: SplitGroup[] = [
      { label: "A", statementIndexes: toReadonlySet([0, 1]) },
      { label: "B", statementIndexes: toReadonlySet([]) },
    ];
    const result = validateSplitGroups(groups, 2);
    expect(result.valid).toBe(false);
    expect(result.emptyGroups).toEqual([1]);
  });

  it("tooManyGroups when exceeding 100", () => {
    const groups: SplitGroup[] = Array.from({ length: 101 }, (_, i) => ({
      label: `G${i}`,
      statementIndexes: toReadonlySet([i]),
    }));
    const result = validateSplitGroups(groups, 101);
    expect(result.tooManyGroups).toBe(true);
    expect(result.valid).toBe(false);
  });
});

// ── createConflictPanelState ──────────────────────────────────────────

describe("createConflictPanelState", () => {
  it("opens with diff tab idle and no migration selected", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
    });
    expect(state.snapshot.migrationId).toBeNull();
    expect(state.snapshot.tab).toBe("diff");
    expect(state.snapshot.diff.status).toBe("idle");
    state.dispose();
  });

  it("filters availableStrategies from resolutionOptions", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
      resolutionOptions: ["accept", "rebase", "convert_to_rename"],
    });
    expect(state.snapshot.availableStrategies).toEqual(["accept", "rebase", "convert_to_rename"]);
    state.dispose();
  });

  // ── Strategy validation ───────────────────────────────────────────

  it("setResolveStrategy rejects a strategy not in resolutionOptions", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
      resolutionOptions: ["accept"],
    });
    state.setResolveStrategy("split");
    expect(state.snapshot.resolveStrategy).toBeNull();
    state.dispose();
  });

  it("setResolveStrategy accepts a strategy in resolutionOptions", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
      resolutionOptions: ["accept", "rebase"],
    });
    state.setResolveStrategy("accept");
    expect(state.snapshot.resolveStrategy).toBe("accept");
    state.dispose();
  });

  // ── Projection warnings ───────────────────────────────────────────

  it("loads diff with projection warnings visible when projection_complete is false", async () => {
    const diffData = makeDiffResponse({
      projection_complete: false,
      unsupported_sql_fragments: [{ sql: "NOTIFY" }] as unknown[],
    });
    const fetchers = makeFetchers({
      conflictDiff: vi.fn().mockResolvedValue(success(diffData)),
    });
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers,
    });
    state.selectMigration("mig-1");
    await flush();
    expect(state.snapshot.diff.status).toBe("loaded");
    if (state.snapshot.diff.status === "loaded") {
      expect(state.snapshot.diff.data.projection_complete).toBe(false);
      expect(state.snapshot.diff.data.unsupported_sql_fragments).toHaveLength(1);
    }
    state.dispose();
  });

  // ── Schema scoping (§ 4.7.5) ─────────────────────────────────────

  it("populates diffSchemaOptions when affected_objects span >1 schema", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
      affectedObjects: [
        { kind: "table", name: "users", schema: "public" },
        { kind: "table", name: "logs", schema: "analytics" },
      ],
    });
    expect(state.snapshot.diffSchemaOptions).toEqual(["analytics", "public"]);
    state.dispose();
  });

  it("setDiffSchema re-fetches conflictDiff with the new schema", async () => {
    const conflictDiff = vi.fn<ConflictPanelFetchers["conflictDiff"]>();
    conflictDiff.mockResolvedValue(success(makeDiffResponse()));
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ conflictDiff }),
      affectedObjects: [
        { kind: "table", name: "users", schema: "public" },
        { kind: "table", name: "logs", schema: "analytics" },
      ],
    });
    state.selectMigration("mig-1");
    await flush();
    expect(conflictDiff).toHaveBeenCalledWith("conn-1", "mig-1", null, expect.any(AbortSignal));

    state.setDiffSchema("analytics");
    await flush();
    expect(conflictDiff).toHaveBeenCalledWith(
      "conn-1",
      "mig-1",
      "analytics",
      expect.any(AbortSignal)
    );
    state.dispose();
  });

  // ── AI explanation non-blocking ───────────────────────────────────

  it("AI explanation failure does not affect diff status", async () => {
    const fetchers = makeFetchers({
      explainConflicts: vi.fn().mockResolvedValue(failure(500, "AI unavailable")),
    });
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers,
    });
    state.selectMigration("mig-1");
    await flush();
    expect(state.snapshot.diff.status).toBe("loaded");

    state.requestExplain();
    await flush();
    expect(state.snapshot.explain.status).toBe("error");
    if (state.snapshot.explain.status === "error") {
      expect(state.snapshot.explain.message).toBe("AI unavailable");
    }
    expect(state.snapshot.diff.status).toBe("loaded");
    state.dispose();
  });

  // ── Rename handoff (§ 4.7.4) ─────────────────────────────────────

  it("applyRenameSuggestion calls resolve with convert_to_rename strategy and index", async () => {
    const resolve = vi.fn<ConflictPanelFetchers["resolve"]>();
    resolve.mockResolvedValue(success(makeMigrationResponse({ id: "mig-renamed" })));
    const onRenameApplySuccess = vi.fn();
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ resolve }),
      onRenameApplySuccess,
    });
    state.selectMigration("mig-1");
    await flush();

    await state.applyRenameSuggestion(2);
    expect(resolve).toHaveBeenCalledWith(
      "conn-1",
      "mig-1",
      { strategy: "convert_to_rename", rename_suggestion_index: 2 },
      expect.any(AbortSignal)
    );
    expect(state.snapshot.renameApply.kind).toBe("success");
    expect(onRenameApplySuccess).toHaveBeenCalled();
    state.dispose();
  });

  // ── Split enforcement (§ 4.7.3) ──────────────────────────────────

  it("toggleSplitStatement enforces each statement in exactly one group", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
      statementCount: 3,
    });
    state.selectMigration("mig-1");

    state.toggleSplitStatement(0, 0);
    state.toggleSplitStatement(0, 1);
    expect(state.snapshot.splitGroups[0].statementIndexes.has(0)).toBe(true);
    expect(state.snapshot.splitGroups[0].statementIndexes.has(1)).toBe(true);

    state.toggleSplitStatement(1, 0);
    expect(state.snapshot.splitGroups[1].statementIndexes.has(0)).toBe(true);
    expect(state.snapshot.splitGroups[0].statementIndexes.has(0)).toBe(false);
    expect(state.snapshot.splitGroups[0].statementIndexes.has(1)).toBe(true);
    state.dispose();
  });

  it("canSubmitSplit is false when statements are unassigned", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
      statementCount: 3,
    });
    state.selectMigration("mig-1");
    state.toggleSplitStatement(0, 0);
    state.toggleSplitStatement(1, 1);
    expect(state.canSubmitSplit).toBe(false);
    expect(state.splitValidation.unassignedStatements).toEqual([2]);
    state.dispose();
  });

  it("canSubmitSplit is true when all statements are assigned", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
      statementCount: 3,
    });
    state.selectMigration("mig-1");
    state.toggleSplitStatement(0, 0);
    state.toggleSplitStatement(0, 1);
    state.toggleSplitStatement(1, 2);
    expect(state.canSubmitSplit).toBe(true);
    state.dispose();
  });

  it("submitSplit sends groups with ascending statement_indexes", async () => {
    const split = vi.fn<ConflictPanelFetchers["split"]>();
    split.mockResolvedValue(
      success({
        contract: "migration_split.v1",
        original_migration_id: "mig-1",
        superseded_by_migration_ids: ["mig-2", "mig-3"],
        migrations: [],
        idempotent_replay: false,
      } satisfies MigrationSplitResponse)
    );
    const onSplitSuccess = vi.fn();
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ split }),
      statementCount: 4,
      onSplitSuccess,
    });
    state.selectMigration("mig-1");

    state.toggleSplitStatement(0, 2);
    state.toggleSplitStatement(0, 0);
    state.toggleSplitStatement(1, 3);
    state.toggleSplitStatement(1, 1);
    state.setSplitComment("split for review");

    await state.submitSplit();
    expect(split).toHaveBeenCalledWith(
      "conn-1",
      "mig-1",
      expect.objectContaining({
        groups: [
          { label: "Group 1", statement_indexes: [0, 2] },
          { label: "Group 2", statement_indexes: [1, 3] },
        ],
        comment: "split for review",
      }),
      expect.any(AbortSignal)
    );
    expect(onSplitSuccess).toHaveBeenCalled();
    state.dispose();
  });

  it("addSplitGroup / removeSplitGroup respect 2–100 bounds", () => {
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers(),
      statementCount: 5,
    });
    state.selectMigration("mig-1");

    expect(state.snapshot.splitGroups).toHaveLength(2);
    state.removeSplitGroup(0);
    expect(state.snapshot.splitGroups).toHaveLength(2);

    state.addSplitGroup();
    expect(state.snapshot.splitGroups).toHaveLength(3);
    state.removeSplitGroup(2);
    expect(state.snapshot.splitGroups).toHaveLength(2);
    state.dispose();
  });

  // ── Resolve submit ────────────────────────────────────────────────

  it("submitResolve sends selected strategy and optional comment", async () => {
    const resolve = vi.fn<ConflictPanelFetchers["resolve"]>();
    resolve.mockResolvedValue(success(makeMigrationResponse()));
    const onResolveSuccess = vi.fn();
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ resolve }),
      resolutionOptions: ["accept", "rebase"],
      onResolveSuccess,
    });
    state.selectMigration("mig-1");
    state.setResolveStrategy("accept");
    state.setResolveComment("approved by team");

    await state.submitResolve();
    expect(resolve).toHaveBeenCalledWith(
      "conn-1",
      "mig-1",
      { strategy: "accept", comment: "approved by team" },
      expect.any(AbortSignal)
    );
    expect(state.snapshot.resolveSubmit.kind).toBe("success");
    expect(onResolveSuccess).toHaveBeenCalled();
    state.dispose();
  });

  it("submitResolve is a no-op when no strategy selected", async () => {
    const resolve = vi.fn<ConflictPanelFetchers["resolve"]>();
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ resolve }),
      resolutionOptions: ["accept"],
    });
    state.selectMigration("mig-1");

    await state.submitResolve();
    expect(resolve).not.toHaveBeenCalled();
    state.dispose();
  });

  // ── Abort on migration change ─────────────────────────────────────

  it("selectMigration aborts in-flight loads and resets state", async () => {
    const signals: AbortSignal[] = [];
    const conflictDiff = vi.fn<ConflictPanelFetchers["conflictDiff"]>().mockImplementation(
      (_c, _m, _s, signal) => {
        signals.push(signal);
        return new Promise<ApiResult<MigrationConflictDiffResponse>>(() => {});
      }
    );
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ conflictDiff }),
    });
    state.selectMigration("mig-1");
    expect(state.snapshot.diff.status).toBe("loading");

    state.selectMigration("mig-2");
    expect(signals[0].aborted).toBe(true);
    expect(state.snapshot.migrationId).toBe("mig-2");
    state.dispose();
  });

  it("dispose aborts in-flight loads", async () => {
    let signal: AbortSignal | null = null;
    const conflictDiff = vi.fn<ConflictPanelFetchers["conflictDiff"]>().mockImplementation(
      (_c, _m, _s, s) => {
        signal = s;
        return new Promise<ApiResult<MigrationConflictDiffResponse>>(() => {});
      }
    );
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ conflictDiff }),
    });
    state.selectMigration("mig-1");
    state.dispose();
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
  });

  // ── Tab-driven lazy loading ───────────────────────────────────────

  it("switching to rename tab loads rename suggestions lazily", async () => {
    const suggestRenameResolution = vi
      .fn<ConflictPanelFetchers["suggestRenameResolution"]>()
      .mockResolvedValue(success(makeRenameResponse()));
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ suggestRenameResolution }),
    });
    state.selectMigration("mig-1");
    await flush();
    expect(suggestRenameResolution).not.toHaveBeenCalled();

    state.setTab("rename");
    await flush();
    expect(suggestRenameResolution).toHaveBeenCalledOnce();
    expect(state.snapshot.renameSuggestions.status).toBe("loaded");
    state.dispose();
  });

  // ── Transport error handling ──────────────────────────────────────

  it("transport error on diff lands on error status without crashing", async () => {
    const onError = vi.fn();
    const state = createConflictPanelState({
      connectionId: "conn-1",
      fetchers: makeFetchers({
        conflictDiff: vi.fn().mockRejectedValue(new Error("timeout")),
      }),
      onError,
    });
    state.selectMigration("mig-1");
    await flush();
    expect(state.snapshot.diff.status).toBe("error");
    if (state.snapshot.diff.status === "error") {
      expect(state.snapshot.diff.message).toBe("timeout");
    }
    expect(onError).toHaveBeenCalled();
    state.dispose();
  });
});
