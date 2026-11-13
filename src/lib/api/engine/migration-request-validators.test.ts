import { describe, expect, it } from "vitest";
import {
  validateApplyRequest,
  validateApplyWindowPatchRequest,
  validateApprovalReviewRequest,
  validateEnvironmentPatchRequest,
  validateGovernancePolicyRequest,
  validateResolveRequest,
  validateRetentionRequest,
  validateSeriesPatchRequest,
} from "./migration-request-validators";

describe("validateApprovalReviewRequest", () => {
  it("passes an approval without a comment", () => {
    const result = validateApprovalReviewRequest({
      idempotency_key: "k".repeat(8),
      decision: "approved",
    });
    expect(result).toEqual({ ok: true });
  });

  it("passes a rejection with a comment", () => {
    const result = validateApprovalReviewRequest({
      idempotency_key: "k".repeat(8),
      decision: "rejected",
      comment: "not safe",
    });
    expect(result).toEqual({ ok: true });
  });

  it("rejects a rejection without a comment", () => {
    const result = validateApprovalReviewRequest({
      idempotency_key: "k".repeat(8),
      decision: "rejected",
    });
    expect(result).toMatchObject({ ok: false, field: "comment" });
  });

  it("rejects a rejection with a blank comment", () => {
    const result = validateApprovalReviewRequest({
      idempotency_key: "k".repeat(8),
      decision: "rejected",
      comment: "   ",
    });
    expect(result).toMatchObject({ ok: false, field: "comment" });
  });
});

describe("validateApplyRequest", () => {
  it("passes a normal apply", () => {
    expect(validateApplyRequest({})).toEqual({ ok: true });
    expect(validateApplyRequest({ confirmed: true })).toEqual({ ok: true });
  });

  it("passes a force-apply with a reason", () => {
    expect(validateApplyRequest({ force_apply: true, force_reason: "hotfix" })).toEqual({
      ok: true,
    });
  });

  it("rejects a force-apply without a reason", () => {
    expect(validateApplyRequest({ force_apply: true })).toMatchObject({
      ok: false,
      field: "force_reason",
    });
  });

  it("rejects a force-apply with a blank reason", () => {
    expect(validateApplyRequest({ force_apply: true, force_reason: "  " })).toMatchObject({
      ok: false,
      field: "force_reason",
    });
  });
});

describe("validateResolveRequest", () => {
  it("passes accept without a target", () => {
    expect(validateResolveRequest({ strategy: "accept" })).toEqual({ ok: true });
  });

  it("requires target_migration_id for rebase", () => {
    expect(validateResolveRequest({ strategy: "rebase" })).toMatchObject({
      ok: false,
      field: "target_migration_id",
    });
    expect(validateResolveRequest({ strategy: "rebase", target_migration_id: "uuid" })).toEqual({
      ok: true,
    });
  });

  it("requires target_migration_id for squash", () => {
    expect(validateResolveRequest({ strategy: "squash" })).toMatchObject({
      ok: false,
      field: "target_migration_id",
    });
    expect(validateResolveRequest({ strategy: "squash", target_migration_id: "uuid" })).toEqual({
      ok: true,
    });
  });

  it("treats null target_migration_id as missing", () => {
    expect(validateResolveRequest({ strategy: "rebase", target_migration_id: null })).toMatchObject(
      { ok: false, field: "target_migration_id" }
    );
  });

  it("requires 2-100 split_groups for split", () => {
    expect(validateResolveRequest({ strategy: "split" })).toMatchObject({
      ok: false,
      field: "split_groups",
    });
    expect(
      validateResolveRequest({
        strategy: "split",
        split_groups: [{ label: "a", statement_indexes: [0] }],
      })
    ).toMatchObject({ ok: false, field: "split_groups" });
    expect(
      validateResolveRequest({
        strategy: "split",
        split_groups: [
          { label: "a", statement_indexes: [0] },
          { label: "b", statement_indexes: [1] },
        ],
      })
    ).toEqual({ ok: true });
  });

  it("rejects split_groups with blank labels or empty statement_indexes", () => {
    expect(
      validateResolveRequest({
        strategy: "split",
        split_groups: [
          { label: " ", statement_indexes: [0] },
          { label: "b", statement_indexes: [1] },
        ],
      })
    ).toMatchObject({ ok: false, field: "split_groups" });
    expect(
      validateResolveRequest({
        strategy: "split",
        split_groups: [
          { label: "a", statement_indexes: [] },
          { label: "b", statement_indexes: [1] },
        ],
      })
    ).toMatchObject({ ok: false, field: "split_groups" });
  });
});

describe("validateRetentionRequest", () => {
  it("passes with retention_hold set", () => {
    expect(
      validateRetentionRequest({
        idempotency_key: "k".repeat(8),
        retention_hold: true,
        reason: "audit",
      })
    ).toEqual({ ok: true });
  });

  it("passes with retained_until set", () => {
    expect(
      validateRetentionRequest({
        idempotency_key: "k".repeat(8),
        retained_until: "2026-12-31T00:00:00Z",
        reason: "audit",
      })
    ).toEqual({ ok: true });
  });

  it("passes with retained_until=null (explicit clear)", () => {
    expect(
      validateRetentionRequest({
        idempotency_key: "k".repeat(8),
        retained_until: null,
        reason: "audit",
      })
    ).toEqual({ ok: true });
  });

  it("rejects when neither is provided", () => {
    expect(
      validateRetentionRequest({
        idempotency_key: "k".repeat(8),
        reason: "audit",
      })
    ).toMatchObject({ ok: false, field: "retention_hold" });
  });
});

describe("validateApplyWindowPatchRequest", () => {
  it("passes when at least one field is provided", () => {
    expect(
      validateApplyWindowPatchRequest({
        idempotency_key: "k".repeat(8),
        is_active: false,
      })
    ).toEqual({ ok: true });
  });

  it("rejects when only idempotency_key is present", () => {
    expect(validateApplyWindowPatchRequest({ idempotency_key: "k".repeat(8) })).toMatchObject({
      ok: false,
      field: "body",
    });
  });
});

describe("validateGovernancePolicyRequest", () => {
  it("passes when at least one policy field is present", () => {
    expect(
      validateGovernancePolicyRequest({
        idempotency_key: "k".repeat(8),
        expected_version: 1,
        self_approval_allowed: false,
      })
    ).toEqual({ ok: true });
  });

  it("rejects when only key and version are present", () => {
    expect(
      validateGovernancePolicyRequest({
        idempotency_key: "k".repeat(8),
        expected_version: 1,
      })
    ).toMatchObject({ ok: false, field: "body" });
  });
});

describe("validateEnvironmentPatchRequest", () => {
  it("passes when a field is provided", () => {
    expect(validateEnvironmentPatchRequest({ name: "prod" })).toEqual({ ok: true });
  });

  it("rejects an empty body", () => {
    expect(validateEnvironmentPatchRequest({})).toMatchObject({
      ok: false,
      field: "body",
    });
  });
});

describe("validateSeriesPatchRequest", () => {
  it("passes when name is provided", () => {
    expect(validateSeriesPatchRequest({ name: "feature-x" })).toEqual({ ok: true });
  });

  it("passes when description is provided (including null to clear)", () => {
    expect(validateSeriesPatchRequest({ description: null })).toEqual({ ok: true });
  });

  it("passes when retention_hold is toggled", () => {
    expect(validateSeriesPatchRequest({ retention_hold: false })).toEqual({ ok: true });
  });

  it("rejects when only idempotency_key is provided", () => {
    expect(validateSeriesPatchRequest({ idempotency_key: "k".repeat(8) })).toMatchObject({
      ok: false,
      field: "body",
    });
  });

  it("rejects an empty body", () => {
    expect(validateSeriesPatchRequest({})).toMatchObject({ ok: false, field: "body" });
  });
});
