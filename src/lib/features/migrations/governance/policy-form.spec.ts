import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client } from "#lib/api/index.ts";
import { policyRead, policyReadWithExplicit } from "#lib/testing/api/fixtures/migrations.ts";
import { governancePolicy } from "#lib/testing/api/fixtures/schema.ts";
import { PolicyEditor } from "./policy-form.svelte.ts";

// Phase 6 task 50 (D20): save sends only the changed fields with `expected_version` and one
// idempotency key; a version mismatch keeps the owner's edits, reloads the policy and resends
// with the new version and the same key; an invalid draft sends nothing.

vi.mock("#lib/api/index.ts", async (actual) => {
  const real = await actual<typeof import("#lib/api/index.ts")>();
  return { ...real, putGovernancePolicy: vi.fn() };
});
const api = await import("#lib/api/index.ts");
const put = vi.mocked(api.putGovernancePolicy);

const client = {} as Client;
const connectionId = "c0000000-0000-4000-8000-000000000001";
const signal = new AbortController().signal;
const mismatch = () =>
  new ApiError({
    status: 409,
    code: "OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH",
    body: {
      code: "OPTIMISTIC_CONCURRENCY_VERSION_MISMATCH",
      error: "The policy changed since it was read.",
    },
  });

describe("PolicyEditor", () => {
  beforeEach(() => {
    put.mockReset();
  });

  it("sends only the changed fields with the version and a key", async () => {
    put.mockResolvedValue({ ...governancePolicy, version: 2 });
    const editor = new PolicyEditor(policyRead);
    editor.draft.review_required_risk_levels = ["destructive"];
    editor.touch("review_required_risk_levels");
    expect(editor.hasChanges).toBe(true);
    expect(await editor.save(client, connectionId, signal)).toEqual({ ok: true, refetch: true });
    expect(put).toHaveBeenCalledTimes(1);
    const body = put.mock.calls[0]![2] as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual([
      "expected_version",
      "idempotency_key",
      "review_required_risk_levels",
    ]);
    expect(body.expected_version).toBe(1);
    expect(body.review_required_risk_levels).toEqual(["destructive"]);
    expect(typeof body.idempotency_key).toBe("string");
    expect((body.idempotency_key as string).length).toBeGreaterThanOrEqual(8);
    expect(editor.saved).toBe(true);
  });

  it("scopes the save to an environment when one is given (task 65, D28)", async () => {
    put.mockResolvedValue({ ...governancePolicy, version: 2 });
    const editor = new PolicyEditor(policyRead);
    editor.draft.review_required_risk_levels = ["destructive"];
    editor.touch("review_required_risk_levels");
    expect(
      await editor.save(client, connectionId, signal, "e1000000-0000-4000-8000-000000000001")
    ).toEqual({ ok: true, refetch: true });
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0]![4]).toBe("e1000000-0000-4000-8000-000000000001");
  });

  it("sends a changed minimum-approvals map for the levels that have one", async () => {
    put.mockResolvedValue({ ...governancePolicy, version: 2 });
    const editor = new PolicyEditor(policyRead);
    (editor.draft.min_approvals_by_risk as Record<string, string>).destructive = "3";
    editor.touch("min_approvals_by_risk");
    await editor.save(client, connectionId, signal);
    const body = put.mock.calls[0]![2] as Record<string, unknown>;
    expect(body.min_approvals_by_risk).toEqual({ destructive: 3, security_sensitive: 1 });
  });

  it("keeps edits across a version mismatch and resends with the new version and the same key", async () => {
    put.mockRejectedValueOnce(mismatch());
    put.mockResolvedValue({ ...governancePolicy, version: 3 });
    const editor = new PolicyEditor(policyRead);
    editor.draft.review_required_risk_levels = ["destructive"];
    editor.touch("review_required_risk_levels");
    const first = await editor.save(client, connectionId, signal);
    expect(first).toEqual({ ok: false, refetch: true });
    expect(editor.stale).toBe(true);
    expect(editor.problem).toBe("The policy changed while you were editing.");
    expect(editor.draft.review_required_risk_levels).toEqual(["destructive"]);
    const key = (put.mock.calls[0]![2] as Record<string, unknown>).idempotency_key;
    // The page refetches: version 2, the review list unchanged on the server.
    editor.reseed(
      {
        ...policyRead,
        effective_policy: { ...policyRead.effective_policy!, version: 2 },
        policy: { ...policyReadWithExplicit.policy!, version: 2 },
      },
      true
    );
    expect(editor.draft.review_required_risk_levels).toEqual(["destructive"]);
    expect(await editor.save(client, connectionId, signal)).toEqual({ ok: true, refetch: true });
    const second = put.mock.calls[1]![2] as Record<string, unknown>;
    expect(second.expected_version).toBe(2);
    expect(second.idempotency_key).toBe(key);
    expect(editor.stale).toBe(false);
  });

  it("words an unsatisfiable policy with its counts (2026-12-13)", async () => {
    put.mockRejectedValueOnce(
      new ApiError({
        status: 409,
        code: "APPROVALS_UNSATISFIABLE",
        body: {
          code: "APPROVALS_UNSATISFIABLE",
          error: "No reviewer pool can meet the policy.",
        },
        detail: {
          code: "APPROVALS_UNSATISFIABLE",
          message: "No reviewer pool can meet the policy.",
          required_approvals: 3,
          eligible_reviewers: 1,
          risk_level: "destructive",
        },
      })
    );
    const editor = new PolicyEditor(policyRead);
    (editor.draft.min_approvals_by_risk as Record<string, string>).destructive = "3";
    editor.touch("min_approvals_by_risk");
    expect(await editor.save(client, connectionId, signal)).toEqual({
      ok: false,
      refetch: false,
    });
    expect(editor.problem).toBe(
      "3 approvals are required for Destructive changes, but only 1 owners and admins could give them. Lower the count or add an owner or admin."
    );
  });

  it("refuses an empty role list and an out-of-range number without sending", async () => {
    const editor = new PolicyEditor(policyRead);
    editor.draft.force_apply_allowed_roles = [];
    editor.touch("force_apply_allowed_roles");
    expect(editor.validationProblem).toMatch(/At least one role/);
    expect(editor.changedBody()).toBeNull();
    expect(await editor.save(client, connectionId, signal)).toEqual({
      ok: false,
      refetch: false,
    });
    expect(put).not.toHaveBeenCalled();

    const numbers = new PolicyEditor(policyRead);
    numbers.draft.backup_freshness_minutes = "0";
    numbers.touch("backup_freshness_minutes");
    expect(numbers.validationProblem).toMatch(/1 to 525600/);
    numbers.draft.backup_freshness_minutes = "60";
    expect(numbers.validationProblem).toBeNull();
  });

  it("sends nothing when nothing changed", async () => {
    const editor = new PolicyEditor(policyRead);
    expect(editor.hasChanges).toBe(false);
    expect(editor.changedBody()).toBeNull();
    expect(await editor.save(client, connectionId, signal)).toEqual({
      ok: false,
      refetch: false,
    });
    expect(put).not.toHaveBeenCalled();
  });
});
