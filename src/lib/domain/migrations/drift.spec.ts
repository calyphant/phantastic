import { describe, expect, it } from "vitest";
import {
  driftClean,
  driftDetected,
  driftFailing,
  driftNeverScanned,
} from "#lib/testing/api/fixtures/migrations.ts";
import { driftErrorLabel, driftState } from "./drift.ts";

// Phase 6 tasks 53 and 54 (D22): a scan that never ran is unknown, not clean; a failing scan is
// not being checked; drift found and not yet adopted is the actionable state.

describe("driftState", () => {
  it("reads the four states from the drift block", () => {
    expect(driftState(driftNeverScanned)).toBe("never-scanned");
    expect(driftState(driftFailing)).toBe("failing");
    expect(driftState(driftDetected)).toBe("detected");
    expect(driftState(driftClean)).toBe("clean");
  });

  it("is unknown when the server sent no drift block", () => {
    expect(driftState(null)).toBe("unknown");
    expect(driftState(undefined)).toBe("unknown");
  });

  it("prefers detected drift over a failing scan", () => {
    expect(driftState({ ...driftDetected, consecutive_failures: 2, last_error: "TIMEOUT" })).toBe(
      "detected"
    );
  });
});

describe("driftErrorLabel", () => {
  it("words every closed last_error code", () => {
    expect(driftErrorLabel("TIMEOUT")).toBe("The scan timed out.");
    expect(driftErrorLabel("UNREACHABLE")).toBe("The database could not be reached.");
    expect(driftErrorLabel("TLS_FAILED")).toBe("The TLS check failed.");
    expect(driftErrorLabel("AUTH_FAILED")).toBe("The database login failed.");
    expect(driftErrorLabel("BLOCKED_HOST")).toBe("The host is blocked.");
    expect(driftErrorLabel("NO_URL")).toBe("The connection has no URL.");
    expect(driftErrorLabel("SCAN_FAILED")).toBe("The scan failed.");
  });
});
