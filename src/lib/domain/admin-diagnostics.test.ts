import { describe, expect, it } from "vitest";
import { DIAGNOSTIC_CHECK_IDS, validateDiagnosticsCheckId } from "./admin-diagnostics";

describe("validateDiagnosticsCheckId", () => {
  it.each(DIAGNOSTIC_CHECK_IDS)("accepts the documented check %s", (id) => {
    expect(validateDiagnosticsCheckId(id)).toEqual({ valid: true, errors: [] });
  });

  it("trims surrounding space before matching", () => {
    expect(validateDiagnosticsCheckId("  redis_connectivity ").valid).toBe(true);
  });

  it("rejects an empty id with a message that says what to do", () => {
    const result = validateDiagnosticsCheckId("   ");
    expect(result.valid).toBe(false);
    expect(result.errors).toEqual(["Enter a check id."]);
  });

  it("rejects an unknown id and lists the known ones", () => {
    const result = validateDiagnosticsCheckId("disk_space");
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toContain("database_connectivity");
  });
});
