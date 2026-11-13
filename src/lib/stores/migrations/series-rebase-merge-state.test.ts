import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiSuccess,
  MigrationResponse,
  MigrationSeriesCompareResponse,
  MigrationSeriesOperationResponse,
  MigrationSeriesResponse,
} from "#lib/api/types.ts";
import {
  compareFingerprint,
  createSeriesRebaseMergeState,
  type ClassifyFailure,
} from "./series-rebase-merge-state.svelte";

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function domainFailure(status: number, code: string, message = `mock ${code}`): ApiFailure {
  return {
    ok: false,
    error: { error: code, detail: { code, message }, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function makeMigration(id: string): MigrationResponse {
  return { id } as MigrationResponse;
}

function makeSeries(id: string): MigrationSeriesResponse {
  return { id, name: id } as MigrationSeriesResponse;
}

function makeCompare(
  overrides: Partial<MigrationSeriesCompareResponse> = {}
): MigrationSeriesCompareResponse {
  return {
    source_series_id: "s1",
    target_series_id: "t1",
    common_ancestor: null,
    common_ancestor_status: "n/a",
    migrations_only_in_source: [],
    migrations_only_in_target: [],
    affected_object_overlap: [],
    sql_checksum_overlap: [],
    conflict_severity_summary: {},
    projected_validation: {},
    projection_uncertainty: {},
    merge_status: "clean",
    warnings: [],
    ...overrides,
  };
}

function makeOpResponse(
  overrides: Partial<MigrationSeriesOperationResponse> = {}
): MigrationSeriesOperationResponse {
  return {
    source_series: makeSeries("s1"),
    target_series: makeSeries("t1"),
    comparison: makeCompare(),
    moved_migration_ids: [],
    squashed_migration_id: null,
    warnings: [],
    ...overrides,
  };
}

function makeClassifier(): ClassifyFailure {
  return vi.fn((failure: ApiFailure) => {
    const detail = failure.error.detail;
    if (
      detail &&
      typeof detail === "object" &&
      !Array.isArray(detail) &&
      "code" in detail &&
      typeof (detail as { code?: unknown }).code === "string"
    ) {
      return (detail as { code: string }).code as ReturnType<ClassifyFailure>;
    }
    return "unknown";
  }) as unknown as ClassifyFailure;
}

describe("compareFingerprint", () => {
  it("is stable across id-set reordering", () => {
    const a = makeCompare({
      migrations_only_in_source: [makeMigration("a"), makeMigration("b")],
    });
    const b = makeCompare({
      migrations_only_in_source: [makeMigration("b"), makeMigration("a")],
    });
    expect(compareFingerprint(a)).toBe(compareFingerprint(b));
  });

  it("changes when merge_status flips", () => {
    const clean = makeCompare({ merge_status: "clean" });
    const conflict = makeCompare({ merge_status: "conflicts" });
    expect(compareFingerprint(clean)).not.toBe(compareFingerprint(conflict));
  });

  it("changes when the common ancestor shifts", () => {
    const a = makeCompare({ common_ancestor: makeMigration("root-1") });
    const b = makeCompare({ common_ancestor: makeMigration("root-2") });
    expect(compareFingerprint(a)).not.toBe(compareFingerprint(b));
  });
});

describe("createSeriesRebaseMergeState — stale re-check", () => {
  it("re-fetches compare and blocks submit when the fingerprint shifts", async () => {
    const reference = makeCompare({
      migrations_only_in_source: [makeMigration("a")],
    });
    const fresh = makeCompare({
      migrations_only_in_source: [makeMigration("a"), makeMigration("b")],
    });

    const rebaseFetcher = vi.fn();
    const state = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "rebase", targetSeriesId: "t1", targetMigrationId: null },
      compareFetcher: async () => ok(fresh),
      rebaseFetcher,
      classifyFailure: makeClassifier(),
    });

    await state.submit();

    expect(rebaseFetcher).not.toHaveBeenCalled();
    expect(state.snapshot.phase.kind).toBe("stale_compare");
    expect(state.snapshot.compareIsFresh).toBe(false);
    if (state.snapshot.phase.kind === "stale_compare") {
      expect(state.snapshot.phase.previous).toBe(reference);
      expect(state.snapshot.phase.current).toBe(fresh);
    }
    state.dispose();
  });

  it("proceeds to the operation when the fingerprint matches", async () => {
    const reference = makeCompare();
    const rebaseFetcher = vi.fn().mockResolvedValue(ok(makeOpResponse()));

    const state = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "rebase", targetSeriesId: "t1", targetMigrationId: null },
      compareFetcher: async () => ok(makeCompare()),
      rebaseFetcher,
      classifyFailure: makeClassifier(),
    });

    await state.submit();

    expect(rebaseFetcher).toHaveBeenCalledTimes(1);
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });

  it("acceptFreshCompare returns to idle with the new fingerprint as reference", async () => {
    const reference = makeCompare();
    const drifted = makeCompare({
      migrations_only_in_source: [makeMigration("late")],
    });
    let compareCall = 0;
    const rebaseFetcher = vi.fn().mockResolvedValue(ok(makeOpResponse()));

    const state = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "rebase", targetSeriesId: "t1", targetMigrationId: null },
      compareFetcher: async () => ok(compareCall++ === 0 ? drifted : drifted),
      rebaseFetcher,
      classifyFailure: makeClassifier(),
    });

    await state.submit();
    expect(state.snapshot.phase.kind).toBe("stale_compare");

    state.acceptFreshCompare();
    expect(state.snapshot.phase.kind).toBe("idle");
    expect(state.snapshot.compareIsFresh).toBe(true);

    await state.submit();
    expect(rebaseFetcher).toHaveBeenCalledTimes(1);
    expect(state.snapshot.phase.kind).toBe("success");
    state.dispose();
  });
});

describe("createSeriesRebaseMergeState — merge body shape", () => {
  it("sends squash_label only in squash mode", async () => {
    const reference = makeCompare();
    let capturedBody: unknown = null;
    const mergeFetcher = vi.fn(async (_c, _s, body) => {
      capturedBody = body;
      return ok(makeOpResponse());
    });

    const moveState = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "merge", targetSeriesId: "t1", mode: "move", squashLabel: "" },
      compareFetcher: async () => ok(reference),
      mergeFetcher,
      classifyFailure: makeClassifier(),
    });
    await moveState.submit();
    expect((capturedBody as { squash_label?: string }).squash_label).toBeUndefined();
    expect((capturedBody as { mode?: string }).mode).toBe("move");

    const squashState = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: {
        op: "merge",
        targetSeriesId: "t1",
        mode: "squash",
        squashLabel: "merged branch",
      },
      compareFetcher: async () => ok(reference),
      mergeFetcher,
      classifyFailure: makeClassifier(),
    });
    await squashState.submit();
    expect((capturedBody as { squash_label?: string }).squash_label).toBe("merged branch");

    moveState.dispose();
    squashState.dispose();
  });

  it("blocks submit when squash label is empty", () => {
    const reference = makeCompare();
    const state = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "merge", targetSeriesId: "t1", mode: "squash", squashLabel: "" },
      compareFetcher: async () => ok(reference),
      mergeFetcher: vi.fn(),
      classifyFailure: makeClassifier(),
    });
    expect(state.snapshot.inputError).not.toBeNull();
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("allows a squash label up to 255 characters (doc max) and rejects over", () => {
    const reference = makeCompare();
    const tooLong = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "merge", targetSeriesId: "t1", mode: "squash", squashLabel: "a".repeat(256) },
      compareFetcher: async () => ok(reference),
      mergeFetcher: vi.fn(),
      classifyFailure: makeClassifier(),
    });
    expect(tooLong.snapshot.inputError).not.toBeNull();
    expect(tooLong.canSubmit).toBe(false);
    tooLong.dispose();

    const atMax = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "merge", targetSeriesId: "t1", mode: "squash", squashLabel: "a".repeat(255) },
      compareFetcher: async () => ok(reference),
      mergeFetcher: vi.fn(),
      classifyFailure: makeClassifier(),
    });
    expect(atMax.snapshot.inputError).toBeNull();
    atMax.dispose();
  });
});

describe("createSeriesRebaseMergeState — merge_status gate", () => {
  it("blocks canSubmit and submit when the reference compare is not clean", async () => {
    const blocked = makeCompare({ merge_status: "blocked" });
    const rebaseFetcher = vi.fn();
    const state = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: blocked,
      input: { op: "rebase", targetSeriesId: "t1", targetMigrationId: null },
      compareFetcher: async () => ok(blocked),
      rebaseFetcher,
      classifyFailure: makeClassifier(),
    });

    expect(state.canSubmit).toBe(false);
    await state.submit();
    expect(rebaseFetcher).not.toHaveBeenCalled();
    state.dispose();
  });

  it("stays blocked after acceptFreshCompare if the fresh compare is still not clean", async () => {
    // Reference starts clean (so the immediate merge_status gate doesn't
    // short-circuit submit before the stale re-check runs) but the fresh
    // compare fetched during submit has since flipped to non-clean.
    const reference = makeCompare({
      migrations_only_in_source: [makeMigration("a")],
      merge_status: "clean",
    });
    const fresh = makeCompare({
      migrations_only_in_source: [makeMigration("a"), makeMigration("b")],
      merge_status: "conflicts",
    });
    const rebaseFetcher = vi.fn();
    const state = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "rebase", targetSeriesId: "t1", targetMigrationId: null },
      compareFetcher: async () => ok(fresh),
      rebaseFetcher,
      classifyFailure: makeClassifier(),
    });

    await state.submit();
    expect(state.snapshot.phase.kind).toBe("stale_compare");
    state.acceptFreshCompare();
    expect(state.canSubmit).toBe(false);
    await state.submit();
    expect(rebaseFetcher).not.toHaveBeenCalled();
    state.dispose();
  });
});

describe("createSeriesRebaseMergeState — operation lock", () => {
  it("fires onOperationLock with the source series id and message", async () => {
    const reference = makeCompare();
    const onOperationLock = vi.fn();

    const state = createSeriesRebaseMergeState({
      connectionId: "c1",
      sourceSeriesId: "s1",
      referenceCompare: reference,
      input: { op: "rebase", targetSeriesId: "t1", targetMigrationId: null },
      compareFetcher: async () => ok(reference),
      rebaseFetcher: async () =>
        domainFailure(423, "series_operation_lock_contention", "merge in flight"),
      classifyFailure: makeClassifier(),
      onOperationLock,
    });

    await state.submit();
    expect(onOperationLock).toHaveBeenCalledWith("s1", "merge in flight");
    state.dispose();
  });
});
