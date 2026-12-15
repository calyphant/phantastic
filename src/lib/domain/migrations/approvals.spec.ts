import { describe, expect, it } from "vitest";
import {
  approvalListParams,
  approvalListSearch,
  approvalRefusal,
  approvalRequestFilters,
  approvalView,
  mayApprove,
  mayCancel,
  within,
} from "./approvals.ts";

// Phase 6 tasks 42 to 46 (D19).

describe("approvalView", () => {
  it("gives each status its next step", () => {
    expect(approvalView("missing").next).toBe("request");
    expect(approvalView("pending").next).toBe("review");
    expect(approvalView("rejected").next).toBe("request");
    expect(approvalView("expired").next).toBe("request");
    expect(approvalView("approved").next).toBeNull();
    expect(approvalView("not_required").next).toBeNull();
  });
  it("shows an unknown status as the server sent it and offers nothing", () => {
    expect(approvalView("escalated")).toMatchObject({
      known: false,
      label: "escalated",
      next: null,
    });
  });
});

describe("who may act", () => {
  const base = { userId: "u1", createdBy: "u2", selfApprovalAllowed: false };
  it("lets an admin approve someone else's request", () => {
    expect(mayApprove({ ...base, admin: true })).toBe(true);
    expect(mayApprove({ ...base, admin: false })).toBe(false);
  });
  it("hides Approve from the creator unless the policy allows it", () => {
    expect(mayApprove({ ...base, admin: true, createdBy: "u1" })).toBe(false);
    expect(mayApprove({ ...base, admin: true, createdBy: "u1", selfApprovalAllowed: true })).toBe(
      true
    );
  });
  it("lets the creator or an admin cancel", () => {
    expect(mayCancel({ admin: true, editor: true, userId: "u1", createdBy: "u2" })).toBe(true);
    expect(mayCancel({ admin: false, editor: true, userId: "u1", createdBy: "u1" })).toBe(true);
    expect(mayCancel({ admin: false, editor: true, userId: "u1", createdBy: "u2" })).toBe(false);
    expect(mayCancel({ admin: false, editor: false, userId: "u1", createdBy: "u1" })).toBe(false);
    expect(mayCancel({ admin: false, editor: true, userId: null, createdBy: null })).toBe(false);
  });
});

describe("within", () => {
  it("counts trimmed characters", () => {
    expect(within("   ", 1, 10)).toBe(false);
    expect(within(" a ", 1, 1)).toBe(true);
    expect(within("abc", 1, 2)).toBe(false);
  });
});

describe("approvalRefusal", () => {
  it("words known codes and falls back to the server's message", () => {
    expect(approvalRefusal("SELF_APPROVAL_FORBIDDEN", "x")).toMatch(/approve your own/);
    expect(approvalRefusal("SOMETHING_NEW", "the server's words")).toBe("the server's words");
  });
});

describe("list filters", () => {
  it("defaults to pending, newest first, from the start", () => {
    const params = approvalListParams(new URLSearchParams());
    expect(params).toEqual({
      status: "pending",
      risk: null,
      expiring: null,
      sort: "newest",
      offset: 0,
    });
    expect(approvalListSearch(params)).toBe("");
  });
  it("reads every status, ignores junk and round-trips the URL", () => {
    const params = approvalListParams(
      new URLSearchParams("status=all&risk=destructive&expiring=week&sort=expiring&offset=25")
    );
    expect(params).toEqual({
      status: null,
      risk: "destructive",
      expiring: "week",
      sort: "expiring",
      offset: 25,
    });
    expect(approvalListSearch(params)).toBe(
      "?status=all&risk=destructive&expiring=week&sort=expiring&offset=25"
    );
    expect(approvalListParams(new URLSearchParams("status=nope&offset=-3")).offset).toBe(0);
  });
  it("turns the expiry window into server bounds from the load's clock", () => {
    const now = Date.parse("2026-12-08T00:00:00Z");
    const filters = approvalRequestFilters(
      { status: "pending", risk: null, expiring: "day", sort: "expiring", offset: 0 },
      now
    );
    expect(filters).toMatchObject({
      status: "pending",
      expires_after: "2026-12-08T00:00:00.000Z",
      expires_before: "2026-12-09T00:00:00.000Z",
      sort_by: "expires_at",
      sort_direction: "asc",
      limit: 25,
      offset: 0,
    });
  });
});
