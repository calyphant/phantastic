import { describe, it, expect, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationResponse,
} from "$lib/api/types";
import {
  buildApplyAllRequest,
  createApplyAllState,
  EMPTY_APPLY_ALL_INPUT,
  initialRevealed,
  type ApplyAllFetcher,
} from "./apply-all-state.svelte";
import type { MigrationRecoveryKey } from "./failure-recovery";

function makeMigration(overrides: Partial<MigrationResponse> = {}): MigrationResponse {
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

function success(rows: MigrationResponse[]): ApiSuccess<MigrationResponse[]> {
  return {
    ok: true,
    data: rows,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function failure(status: number, detail: unknown, errorCode = "http_error"): ApiFailure {
  return {
    ok: false,
    error: { error: errorCode, detail: detail as never, status, request_id: "req-1" },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function classifyFactory(map: Record<number, MigrationRecoveryKey | "not_found">) {
  return (f: ApiFailure): MigrationRecoveryKey | "not_found" => map[f.meta.status] ?? "unknown";
}

const flush = () => new Promise<void>((r) => setTimeout(r, 0));

describe("buildApplyAllRequest", () => {
  it("emits only the idempotency key on an empty batch input", () => {
    expect(buildApplyAllRequest(EMPTY_APPLY_ALL_INPUT, "k1")).toEqual({ idempotency_key: "k1" });
  });

  it("trims confirmation token whitespace and emits only when non-empty", () => {
    const body = buildApplyAllRequest(
      { ...EMPTY_APPLY_ALL_INPUT, confirmed: true, confirmToken: "  tok  " },
      "k1"
    );
    expect(body).toEqual({ idempotency_key: "k1", confirmed: true, confirm_token: "tok" });
  });

  it("emits force_apply + force_reason together, omits reason when blank", () => {
    const withReason = buildApplyAllRequest(
      { ...EMPTY_APPLY_ALL_INPUT, forceApply: true, forceReason: "one-shot" },
      "k1"
    );
    expect(withReason.force_apply).toBe(true);
    expect(withReason.force_reason).toBe("one-shot");

    const withoutReason = buildApplyAllRequest(
      { ...EMPTY_APPLY_ALL_INPUT, forceApply: true, forceReason: "  " },
      "k1"
    );
    expect(withoutReason.force_apply).toBe(true);
    expect("force_reason" in withoutReason).toBe(false);
  });
});

describe("initialRevealed", () => {
  it("reveals confirmation for any row that requires confirmation", () => {
    const revealed = initialRevealed(
      [makeMigration(), makeMigration({ id: "m2", requires_confirmation: true })],
      [],
      false
    );
    expect(revealed.has("confirmation")).toBe(true);
    expect(revealed.has("backup")).toBe(false);
    expect(revealed.has("force")).toBe(false);
  });

  it("reveals backup when any row's risk_level intersects the policy list", () => {
    const revealed = initialRevealed(
      [makeMigration({ risk_level: "high" })],
      ["destructive", "high"],
      false
    );
    expect(revealed.has("backup")).toBe(true);
  });

  it("reveals force when the viewer's role is allowed to force-apply", () => {
    const revealed = initialRevealed([makeMigration()], [], true);
    expect(revealed).toEqual(new Set(["force"]));
  });

  it("reveals nothing for a routine batch and viewer without force rights", () => {
    const revealed = initialRevealed([makeMigration()], [], false);
    expect(revealed.size).toBe(0);
  });
});

describe("createApplyAllState", () => {
  it("opens idle for a routine batch and can submit immediately", () => {
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration(), makeMigration({ id: "m2" })],
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    expect(state.snapshot.phase.kind).toBe("idle");
    expect(state.snapshot.revealed.size).toBe(0);
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("cannot submit an empty batch", () => {
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [],
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    expect(state.canSubmit).toBe(false);
    state.dispose();
  });

  it("reveals confirmation section pre-emptively for a batch with a confirmation-requiring row", () => {
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration({ requires_confirmation: true })],
      fetch: vi.fn(),
      classifyFailure: classifyFactory({}),
    });
    expect(state.snapshot.revealed.has("confirmation")).toBe(true);
    // Revealed does NOT mean required: the pre-emptive reveal lets the user
    // decide; the backend gate flags the field on the resubmit if needed.
    expect(state.snapshot.requiredFields.size).toBe(0);
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("submits, transitions to success, and emits onSuccess with the applied array", async () => {
    const fetch = vi.fn<ApplyAllFetcher>();
    const applied = [makeMigration({ applied: true })];
    fetch.mockResolvedValue(success(applied));
    const onSuccess = vi.fn();
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration()],
      fetch,
      classifyFailure: classifyFactory({}),
      onSuccess,
    });
    await state.submit();
    expect(state.snapshot.phase).toMatchObject({ kind: "success", applied });
    expect(onSuccess).toHaveBeenCalledWith(applied);
    state.dispose();
  });

  it("BATCH_GOVERNANCE_INPUT_REQUIRED reveals batch inputs and re-enables submit without per-row fields", async () => {
    const fetch = vi
      .fn<ApplyAllFetcher>()
      .mockResolvedValueOnce(failure(409, { code: "batch_governance_input_required" }));
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration({ risk_level: "high" }), makeMigration({ id: "m2" })],
      fetch,
      classifyFailure: classifyFactory({ 409: "batch_governance_input_required" }),
      backupRequiredRiskLevels: ["high"],
      forceApplyAllowedForViewer: true,
    });
    await state.submit();
    const phase = state.snapshot.phase;
    expect(phase.kind).toBe("blocked");
    if (phase.kind !== "blocked") throw new Error("phase");
    expect(phase.branch.failureType).toBe("batch_governance_input_required");
    expect(phase.branch.resubmitFields).toEqual([]);
    expect(state.snapshot.revealed.has("backup")).toBe(true);
    expect(state.snapshot.revealed.has("force")).toBe(true);
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("CONFIRMATION_REQUIRED demands confirmed + confirm_token and blocks submit until filled", async () => {
    const fetch = vi
      .fn<ApplyAllFetcher>()
      .mockResolvedValueOnce(failure(409, { code: "confirmation_required" }));
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration()],
      fetch,
      classifyFailure: classifyFactory({ 409: "confirmation_required" }),
    });
    await state.submit();
    expect(state.snapshot.requiredFields.has("confirmed")).toBe(true);
    expect(state.snapshot.requiredFields.has("confirm_token")).toBe(true);
    expect(state.snapshot.revealed.has("confirmation")).toBe(true);
    expect(state.canSubmit).toBe(false);
    state.setInput({ confirmed: true, confirmToken: "tok12345" });
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("BACKUP_REQUIRED reveals backup picker and requires backup_id", async () => {
    const fetch = vi
      .fn<ApplyAllFetcher>()
      .mockResolvedValueOnce(failure(409, { code: "backup_required" }));
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration()],
      fetch,
      classifyFailure: classifyFactory({ 409: "backup_required" }),
    });
    await state.submit();
    expect(state.snapshot.revealed.has("backup")).toBe(true);
    expect(state.snapshot.requiredFields.has("backup_id")).toBe(true);
    expect(state.canSubmit).toBe(false);
    state.setInput({ backupId: "bkp-1" });
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("PROJECTED_CHAIN_VALIDATION_FAILED demands force_apply + force_reason", async () => {
    const fetch = vi
      .fn<ApplyAllFetcher>()
      .mockResolvedValueOnce(failure(409, { code: "projected_chain_validation_failed" }));
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration()],
      fetch,
      classifyFailure: classifyFactory({ 409: "projected_chain_validation_failed" }),
      forceApplyAllowedForViewer: true,
    });
    await state.submit();
    expect(state.snapshot.requiredFields.has("force_apply")).toBe(true);
    expect(state.snapshot.requiredFields.has("force_reason")).toBe(true);
    state.setInput({ forceApply: true, forceReason: "prod outage" });
    expect(state.canSubmit).toBe(true);
    state.dispose();
  });

  it("APPLY_LOCK_CONTENTION renders an informational branch that keeps submit disabled", async () => {
    const fetch = vi
      .fn<ApplyAllFetcher>()
      .mockResolvedValueOnce(failure(409, { code: "apply_lock_contention" }));
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration()],
      fetch,
      classifyFailure: classifyFactory({ 409: "apply_lock_contention" }),
    });
    await state.submit();
    expect(state.canSubmit).toBe(false);
    const phase = state.snapshot.phase;
    if (phase.kind !== "blocked") throw new Error("phase");
    expect(phase.branch.id).toBe("apply_lock_contention");
    state.dispose();
  });

  it("404 lands on an error phase with connection_not_found (batch has no per-migration id at this layer)", async () => {
    const fetch = vi.fn<ApplyAllFetcher>().mockResolvedValueOnce(failure(404, null, "not_found"));
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration()],
      fetch,
      classifyFailure: classifyFactory({ 404: "not_found" }),
    });
    await state.submit();
    expect(state.snapshot.phase).toMatchObject({
      kind: "error",
      failureType: "connection_not_found",
    });
    state.dispose();
  });

  it("reuses the idempotency key across a resubmit within one attempt, mints a new one after cancel", async () => {
    const seen: string[] = [];
    const fetch = vi.fn<ApplyAllFetcher>().mockImplementation(async (_c, body) => {
      seen.push(body.idempotency_key ?? "");
      return failure(409, { code: "confirmation_required" });
    });
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration()],
      fetch,
      classifyFailure: classifyFactory({ 409: "confirmation_required" }),
    });
    await state.submit();
    state.setInput({ confirmed: true, confirmToken: "tok12345" });
    await state.submit();
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBe(seen[1]);

    state.cancel();
    fetch.mockImplementationOnce(async (_c, body) => {
      seen.push(body.idempotency_key ?? "");
      return success([]);
    });
    await state.submit();
    expect(seen).toHaveLength(3);
    expect(seen[2]).not.toBe(seen[0]);
    state.dispose();
  });

  it("dispose aborts an in-flight submit and drops the late result", async () => {
    let signal: AbortSignal | null = null;
    let resolve: (v: ApiResult<MigrationResponse[]>) => void = () => {};
    const fetch = vi.fn<ApplyAllFetcher>().mockImplementation(
      (_c, _b, s) =>
        new Promise<ApiResult<MigrationResponse[]>>((res) => {
          signal = s;
          resolve = res;
        })
    );
    const state = createApplyAllState({
      connectionId: "conn-1",
      migrations: [makeMigration()],
      fetch,
      classifyFailure: classifyFactory({}),
    });
    void state.submit();
    state.dispose();
    expect((signal as AbortSignal | null)?.aborted).toBe(true);
    resolve(success([]));
    await flush();
    expect(state.snapshot.phase.kind).toBe("submitting");
  });
});
