import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationApplyWindowResponse,
  MigrationGovernancePolicyGetResponse,
  MigrationGovernancePolicyRequest,
  MigrationGovernancePolicyResponse,
  MigrationPaginatedList,
} from "#lib/api/types.ts";
import {
  createGovernancePolicyState,
  GOVERNANCE_POLICY_FIELD_KEYS,
  isGovernancePolicyFieldExplicit,
  readGovernancePolicyField,
  validateGovernancePolicyOverrides,
  type GovernancePolicyFetchers,
} from "./governance-policy-state.svelte";

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function fail(code: string, message = "err", status = 409): ApiFailure {
  return {
    ok: false,
    error: { error: "conflict", detail: { code, message }, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function makePolicy(
  overrides: Partial<MigrationGovernancePolicyResponse> = {}
): MigrationGovernancePolicyResponse {
  return {
    id: "pol-1",
    workspace_id: "ws",
    connection_id: "conn-1",
    environment_id: null,
    scope_kind: "connection",
    min_approvals_by_risk: { normal: 1, destructive: 2 },
    review_required_risk_levels: ["destructive"],
    backup_required_risk_levels: ["destructive"],
    backup_freshness_minutes: 60,
    apply_window_required_risk_levels: [],
    force_apply_allowed_roles: ["admin"],
    active_series_switch_allowed_roles: ["editor", "admin"],
    self_approval_allowed: false,
    version: 3,
    emergency_force_apply_allowed: false,
    force_apply_bypass_apply_windows: false,
    event_retention_days: 30,
    bundle_retention_days: 14,
    ai_advisory_retention_days: 7,
    sql_preview_redaction_policy: {},
    created_by: "user-1",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
    ...overrides,
  };
}

function makeGetResponse(
  policy: MigrationGovernancePolicyResponse | null,
  effective: MigrationGovernancePolicyResponse = makePolicy({
    id: "eff-1",
    scope_kind: "workspace",
    connection_id: null,
  })
): MigrationGovernancePolicyGetResponse {
  return {
    requested_scope: {
      workspace_id: "ws",
      connection_id: "conn-1",
      environment_id: null,
      scope_kind: "connection",
    },
    policy,
    effective_policy: effective,
  };
}

function makeWindowsList(
  items: MigrationApplyWindowResponse[] = []
): MigrationPaginatedList<MigrationApplyWindowResponse> {
  return { items, total: items.length, limit: items.length, offset: 0 };
}

function makeFetchers(overrides: Partial<GovernancePolicyFetchers> = {}): GovernancePolicyFetchers {
  return {
    getPolicy: vi.fn(async (): Promise<ApiResult<MigrationGovernancePolicyGetResponse>> =>
      ok(makeGetResponse(makePolicy()))
    ),
    updatePolicy: vi.fn(
      async (
        _id: string,
        body: MigrationGovernancePolicyRequest
      ): Promise<ApiResult<MigrationGovernancePolicyResponse>> =>
        ok(makePolicy({ version: body.expected_version + 1 }))
    ),
    listWindows: vi.fn(async () => ok(makeWindowsList())),
    classifyFailure: vi.fn((f: ApiFailure) => {
      const detail = f.error.detail;
      if (
        detail &&
        typeof detail === "object" &&
        !Array.isArray(detail) &&
        typeof (detail as { code?: unknown }).code === "string"
      ) {
        const code = (detail as { code: string }).code;
        return code as ReturnType<GovernancePolicyFetchers["classifyFailure"]>;
      }
      return "unknown";
    }),
    ...overrides,
  };
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe("createGovernancePolicyState — initial load", () => {
  it("loads policy and windows in parallel", async () => {
    const fetchers = makeFetchers();
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    expect(state.snapshot.loading).toBe(true);
    await flush();
    await flush();
    expect(state.snapshot.policy.status).toBe("loaded");
    expect(state.snapshot.windows.status).toBe("loaded");
    expect(state.snapshot.expectedVersion).toBe(3);
    state.dispose();
  });

  it("loads with expectedVersion=1 when no explicit policy at this scope (backend creates at version 1)", async () => {
    const fetchers = makeFetchers({
      getPolicy: vi.fn(async () => ok(makeGetResponse(null))),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    await flush();
    expect(state.snapshot.expectedVersion).toBe(1);
    state.dispose();
  });

  it("surfaces load errors with a classified failure type", async () => {
    const fetchers = makeFetchers({
      getPolicy: vi.fn(async () => fail("insufficient_role", "no", 403)),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    await flush();
    if (state.snapshot.policy.status !== "error") throw new Error("expected error");
    expect(state.snapshot.policy.failureType).toBe("insufficient_role");
    state.dispose();
  });
});

describe("validateGovernancePolicyOverrides", () => {
  it("rejects an empty role set (doc requires 1-20 entries)", () => {
    const errors = validateGovernancePolicyOverrides({ force_apply_allowed_roles: [] });
    expect(errors.force_apply_allowed_roles).not.toBeUndefined();
  });

  it("accepts a non-empty role set", () => {
    const errors = validateGovernancePolicyOverrides({ force_apply_allowed_roles: ["admin"] });
    expect(errors.force_apply_allowed_roles).toBeUndefined();
  });

  it("rejects backup_freshness_minutes below 1 or above 525600", () => {
    expect(
      validateGovernancePolicyOverrides({ backup_freshness_minutes: 0 }).backup_freshness_minutes
    ).not.toBeUndefined();
    expect(
      validateGovernancePolicyOverrides({ backup_freshness_minutes: 525_601 })
        .backup_freshness_minutes
    ).not.toBeUndefined();
    expect(
      validateGovernancePolicyOverrides({ backup_freshness_minutes: 60 }).backup_freshness_minutes
    ).toBeUndefined();
  });

  it("rejects retention-day fields below 1 or above 3650", () => {
    expect(
      validateGovernancePolicyOverrides({ event_retention_days: 0 }).event_retention_days
    ).not.toBeUndefined();
    expect(
      validateGovernancePolicyOverrides({ bundle_retention_days: 3651 }).bundle_retention_days
    ).not.toBeUndefined();
    expect(
      validateGovernancePolicyOverrides({ ai_advisory_retention_days: 30 })
        .ai_advisory_retention_days
    ).toBeUndefined();
  });

  it("rejects min_approvals_by_risk values outside 0-10", () => {
    expect(
      validateGovernancePolicyOverrides({ min_approvals_by_risk: { destructive: 11 } })
        .min_approvals_by_risk
    ).not.toBeUndefined();
    expect(
      validateGovernancePolicyOverrides({ min_approvals_by_risk: { destructive: 2 } })
        .min_approvals_by_risk
    ).toBeUndefined();
  });
});

describe("createGovernancePolicyState — overrides", () => {
  it("tracks overrides in the snapshot", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    state.setOverride("self_approval_allowed", true);
    expect(state.snapshot.overrides.self_approval_allowed).toBe(true);
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("removes an override when undefined is passed", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    state.setOverride("self_approval_allowed", true);
    state.setOverride("self_approval_allowed", undefined);
    expect("self_approval_allowed" in state.snapshot.overrides).toBe(false);
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("discardOverrides clears every pending edit", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    state.setOverride("self_approval_allowed", true);
    state.setOverride("event_retention_days", 90);
    state.discardOverrides();
    expect(Object.keys(state.snapshot.overrides).length).toBe(0);
    state.dispose();
  });

  it("blocks canSubmit and populates fieldErrors for an out-of-range override", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    state.setOverride("force_apply_allowed_roles", []);
    expect(state.snapshot.fieldErrors.force_apply_allowed_roles).not.toBeUndefined();
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("does not call updatePolicy when fieldErrors are present", async () => {
    const updateMock = vi.fn();
    const state = createGovernancePolicyState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ updatePolicy: updateMock }),
    });
    await flush();
    state.setOverride("event_retention_days", 0);
    await state.submit();
    expect(updateMock).not.toHaveBeenCalled();
    state.dispose();
  });

  it("re-validates and clears fieldErrors once the override is fixed", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    state.setOverride("backup_freshness_minutes", 0);
    expect(state.canSubmit).toBe(false);
    state.setOverride("backup_freshness_minutes", 60);
    expect(state.snapshot.fieldErrors.backup_freshness_minutes).toBeUndefined();
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });
});

describe("createGovernancePolicyState — submit", () => {
  it("PUTs only overridden fields with expected_version + idempotency_key", async () => {
    let captured: MigrationGovernancePolicyRequest | null = null;
    const fetchers = makeFetchers({
      updatePolicy: vi.fn(async (_id, body) => {
        captured = body;
        return ok(makePolicy({ version: body.expected_version + 1 }));
      }),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    state.setOverride("self_approval_allowed", true);
    state.setOverride("backup_freshness_minutes", 30);
    await state.submit();
    expect(captured).not.toBeNull();
    expect(captured!.self_approval_allowed).toBe(true);
    expect(captured!.backup_freshness_minutes).toBe(30);
    expect(captured!.expected_version).toBe(3);
    expect(typeof captured!.idempotency_key).toBe("string");
    // Non-overridden fields must not leak into the body.
    expect("event_retention_days" in captured!).toBe(false);
    state.dispose();
  });

  it("phases to success and updates expectedVersion", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    state.setOverride("self_approval_allowed", true);
    await state.submit();
    expect(state.snapshot.submit.kind).toBe("success");
    expect(state.snapshot.expectedVersion).toBe(4);
    // Overrides clear after success — form now reflects the fresh policy row.
    expect(Object.keys(state.snapshot.overrides).length).toBe(0);
    state.dispose();
  });

  it("does not submit when there are no overrides", async () => {
    const updateMock = vi.fn();
    const fetchers = makeFetchers({ updatePolicy: updateMock });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    await state.submit();
    expect(updateMock).not.toHaveBeenCalled();
    state.dispose();
  });

  it("classifies non-mismatch failures under the error phase", async () => {
    const fetchers = makeFetchers({
      updatePolicy: vi.fn(async () => fail("governance_policy_malformed", "bad", 422)),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    state.setOverride("self_approval_allowed", true);
    await state.submit();
    if (state.snapshot.submit.kind !== "error") throw new Error("expected error");
    expect(state.snapshot.submit.failureType).toBe("governance_policy_malformed");
    state.dispose();
  });
});

describe("createGovernancePolicyState — version mismatch escape flow", () => {
  it("routes optimistic_concurrency_version_mismatch to its own phase", async () => {
    const fetchers = makeFetchers({
      updatePolicy: vi.fn(async () =>
        fail("optimistic_concurrency_version_mismatch", "someone changed it", 409)
      ),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    state.setOverride("self_approval_allowed", true);
    await state.submit();
    if (state.snapshot.submit.kind !== "version_mismatch") throw new Error("expected mismatch");
    expect(state.snapshot.submit.attempted.self_approval_allowed).toBe(true);
    // Original overrides remain until the user picks an escape.
    expect(state.snapshot.overrides.self_approval_allowed).toBe(true);
    state.dispose();
  });

  it("discardAfterMismatch clears both overrides and the mismatch phase", async () => {
    const fetchers = makeFetchers({
      updatePolicy: vi.fn(async () =>
        fail("optimistic_concurrency_version_mismatch", "conflict", 409)
      ),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    state.setOverride("self_approval_allowed", true);
    await state.submit();
    state.discardAfterMismatch();
    expect(Object.keys(state.snapshot.overrides).length).toBe(0);
    expect(state.snapshot.submit.kind).toBe("idle");
    state.dispose();
  });

  it("formatAttemptedForClipboard returns sorted JSON of the attempted overrides", async () => {
    const fetchers = makeFetchers({
      updatePolicy: vi.fn(async () =>
        fail("optimistic_concurrency_version_mismatch", "conflict", 409)
      ),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    state.setOverride("self_approval_allowed", true);
    state.setOverride("backup_freshness_minutes", 45);
    await state.submit();
    const dumped = state.formatAttemptedForClipboard();
    expect(dumped).toContain('"backup_freshness_minutes": 45');
    expect(dumped).toContain('"self_approval_allowed": true');
    // Sorted deterministically — b before s.
    expect(dumped.indexOf("backup_freshness_minutes")).toBeLessThan(
      dumped.indexOf("self_approval_allowed")
    );
    state.dispose();
  });

  it("reloadAfterMismatch refreshes and returns the fresh expectedVersion", async () => {
    let version = 3;
    const fetchers = makeFetchers({
      getPolicy: vi.fn(async () => ok(makeGetResponse(makePolicy({ version })))),
      updatePolicy: vi.fn(async () =>
        fail("optimistic_concurrency_version_mismatch", "conflict", 409)
      ),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    state.setOverride("self_approval_allowed", true);
    await state.submit();
    expect(state.snapshot.expectedVersion).toBe(3);
    version = 7;
    await state.reloadAfterMismatch();
    // The overrides survive so the user can review + resubmit against the
    // fresh version.
    expect(state.snapshot.overrides.self_approval_allowed).toBe(true);
    expect(state.snapshot.expectedVersion).toBe(7);
    expect(state.snapshot.submit.kind).toBe("idle");
    state.dispose();
  });
});

describe("readGovernancePolicyField + isGovernancePolicyFieldExplicit", () => {
  it("prefers override > policy > effective", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    state.setOverride("event_retention_days", 90);
    expect(readGovernancePolicyField(state.snapshot, "event_retention_days")).toBe(90);
    state.dispose();
  });

  it("falls back to effective when the scope has no explicit policy", async () => {
    const state = createGovernancePolicyState({
      connectionId: "conn-1",
      fetchers: makeFetchers({
        getPolicy: vi.fn(async () =>
          ok(makeGetResponse(null, makePolicy({ event_retention_days: 55 })))
        ),
      }),
    });
    await flush();
    expect(readGovernancePolicyField(state.snapshot, "event_retention_days")).toBe(55);
    expect(isGovernancePolicyFieldExplicit(state.snapshot, "event_retention_days")).toBe(false);
    state.setOverride("event_retention_days", 90);
    expect(isGovernancePolicyFieldExplicit(state.snapshot, "event_retention_days")).toBe(true);
    state.dispose();
  });

  it("treats every field as explicit when a scoped policy exists", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    for (const key of GOVERNANCE_POLICY_FIELD_KEYS) {
      expect(isGovernancePolicyFieldExplicit(state.snapshot, key)).toBe(true);
    }
    state.dispose();
  });
});

describe("createGovernancePolicyState — environment scope switch", () => {
  it("re-loads when the environment scope changes and clears overrides", async () => {
    const getPolicy = vi.fn(async () => ok(makeGetResponse(makePolicy())));
    const state = createGovernancePolicyState({
      connectionId: "conn-1",
      fetchers: makeFetchers({ getPolicy }),
    });
    await flush();
    state.setOverride("self_approval_allowed", true);
    state.setEnvironmentId("env-1");
    await flush();
    await flush();
    // Called at least twice: once for initial mount, once for the switch.
    expect(getPolicy.mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(state.snapshot.environmentId).toBe("env-1");
    expect(Object.keys(state.snapshot.overrides).length).toBe(0);
    state.dispose();
  });
});

describe("createGovernancePolicyState — apply-window local splicing", () => {
  it("inserts an unseen window and updates an existing one in place", async () => {
    const existing: MigrationApplyWindowResponse = {
      id: "win-1",
      workspace_id: "ws",
      connection_id: "conn-1",
      name: "biz",
      timezone: "UTC",
      days_of_week: [1, 2, 3, 4, 5], // opaque round-trip data — this suite only asserts id/name splicing, not day meaning
      start_time: "09:00:00",
      end_time: "17:00:00",
      applies_to_risk_levels: ["destructive"],
      is_active: true,
      created_by: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    } as unknown as MigrationApplyWindowResponse;
    const fetchers = makeFetchers({
      listWindows: vi.fn(async () => ok(makeWindowsList([existing]))),
    });
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers });
    await flush();
    await flush();
    state.replaceApplyWindow({ ...existing, name: "biz-2" });
    if (state.snapshot.windows.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.windows.items.find((w) => w.id === "win-1")?.name).toBe("biz-2");
    const inserted: MigrationApplyWindowResponse = { ...existing, id: "win-2", name: "extra" };
    state.replaceApplyWindow(inserted);
    if (state.snapshot.windows.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.windows.items.map((w) => w.id)).toContain("win-2");
    state.dispose();
  });

  it("removes a deleted window from the list", async () => {
    const existing: MigrationApplyWindowResponse = {
      id: "win-1",
      workspace_id: "ws",
      connection_id: "conn-1",
      name: "biz",
      timezone: "UTC",
      days_of_week: [1], // opaque round-trip data — this suite only asserts list removal, not day meaning
      start_time: "09:00:00",
      end_time: "17:00:00",
      applies_to_risk_levels: [],
      is_active: true,
      created_by: null,
      created_at: "2026-01-01T00:00:00Z",
      updated_at: "2026-01-01T00:00:00Z",
    } as unknown as MigrationApplyWindowResponse;
    const state = createGovernancePolicyState({
      connectionId: "conn-1",
      fetchers: makeFetchers({
        listWindows: vi.fn(async () => ok(makeWindowsList([existing]))),
      }),
    });
    await flush();
    await flush();
    state.removeApplyWindow("win-1");
    if (state.snapshot.windows.status !== "loaded") throw new Error("expected loaded");
    expect(state.snapshot.windows.items).toHaveLength(0);
    state.dispose();
  });
});

describe("createGovernancePolicyState — disposal", () => {
  it("stops accepting mutations after dispose", async () => {
    const state = createGovernancePolicyState({ connectionId: "conn-1", fetchers: makeFetchers() });
    await flush();
    state.dispose();
    state.setOverride("self_approval_allowed", true);
    expect(state.snapshot.overrides.self_approval_allowed).toBeUndefined();
  });
});
