import { describe, expect, it } from "vitest";
import { ApiError } from "#lib/api/index.ts";
import { formatLimit, isPlanLimit } from "./plan-limit.ts";

const plain = (text: string | null) => text?.replace(/\s/g, " ");

describe("isPlanLimit", () => {
  it("is true for any 402 and for the access check's plan_limit blocker", () => {
    expect(isPlanLimit(new ApiError({ status: 402, code: "unknown" }))).toBe(true);
    expect(isPlanLimit({ code: "plan_limit", label: "Limit reached" })).toBe(true);
  });

  it("is false for other refusals", () => {
    expect(isPlanLimit(new ApiError({ status: 403, code: "plan_limit" }))).toBe(false);
    expect(isPlanLimit(new ApiError({ status: 429, code: "RATE_LIMITED" }))).toBe(false);
    expect(isPlanLimit({ code: "role_required" })).toBe(false);
    expect(isPlanLimit(null)).toBe(false);
    expect(isPlanLimit("402")).toBe(false);
  });
});

describe("formatLimit", () => {
  it("formats each limit in its own unit", () => {
    expect(formatLimit("connections", 12_000, "en-US")).toBe("12,000");
    expect(plain(formatLimit("max_backup_storage_bytes", 10 * 1024 ** 3, "en-US"))).toBe("10 GB");
    expect(plain(formatLimit("query_timeout_seconds", 90, "en-US"))).toBe("1 min 30 sec");
    expect(formatLimit("backup_retention_days", 1, "en-US")).toBe("1 day");
    expect(formatLimit("backup_retention_days", 30, "en-US")).toBe("30 days");
  });

  it("gives null for a figure that is not a finite number", () => {
    expect(formatLimit("connections", Number.NaN, "en-US")).toBeNull();
  });
});
