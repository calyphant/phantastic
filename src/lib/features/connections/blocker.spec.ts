import { describe, expect, it } from "vitest";
import {
  baselineRequiredConnection,
  readOnlyConnection,
  readWriteConnection,
  unverifiedConnection,
} from "#lib/testing/api/fixtures/connections.ts";
import { blockerOf } from "./blocker.ts";

describe("blockerOf", () => {
  it("shows none for a ready, writable, active connection", () => {
    expect(blockerOf(readWriteConnection)).toBeNull();
  });

  it("orders unreachable before everything else", () => {
    const c = { ...baselineRequiredConnection, status: "unreachable" as const };
    expect(blockerOf(c)).toMatch(/could not be reached/);
  });

  it("shows the baseline's own error on a degraded connection", () => {
    const c = {
      ...baselineRequiredConnection,
      status: "degraded" as const,
      baseline_state: { ...baselineRequiredConnection.baseline_state, last_error: "timed out" },
    };
    expect(blockerOf(c)).toBe("timed out");
  });

  it("names the baseline, then sleep, then a read-only role", () => {
    expect(blockerOf(baselineRequiredConnection)).toMatch(/baseline/);
    expect(blockerOf({ ...readWriteConnection, status: "sleeping" })).toMatch(/asleep/);
    expect(blockerOf(readOnlyConnection)).toMatch(/standby/);
    const noGrants = {
      ...readOnlyConnection,
      capabilities: {
        ...readOnlyConnection.capabilities,
        access: readOnlyConnection.capabilities.access && {
          ...readOnlyConnection.capabilities.access,
          reason: "NO_WRITE_PRIVILEGES" as const,
        },
      },
    };
    expect(blockerOf(noGrants)).toMatch(/read but not write/);
  });

  it("says unverified write access is unknown, not read-only", () => {
    expect(blockerOf(unverifiedConnection)).toBe("The role's privileges could not be read.");
    const neither = {
      ...readWriteConnection,
      capabilities: { ...readWriteConnection.capabilities, access: null, privileges: null },
    };
    expect(blockerOf(neither)).toBe("The role's privileges could not be read.");
  });
});
