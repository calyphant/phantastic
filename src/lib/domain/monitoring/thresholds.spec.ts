import { describe, expect, it } from "vitest";
import {
  BLOAT_RATIO_THRESHOLDS,
  CACHE_HIT_RATIO_THRESHOLDS,
  CHECKPOINT_REQUESTED_PCT_THRESHOLDS,
  CONNECTION_UTILIZATION_THRESHOLDS,
  LONG_TXN_SECONDS_THRESHOLDS,
  REPLICATION_LAG_SECONDS_THRESHOLDS,
  XID_PERCENT_USED_THRESHOLDS,
  classifyAboveThreshold,
  classifyBelowThreshold,
  metricStatusTone,
} from "./thresholds.ts";

describe("monitoring thresholds", () => {
  it("classifies cache hit ratios (higher is better)", () => {
    const { warningBelow, criticalBelow } = CACHE_HIT_RATIO_THRESHOLDS;
    expect(classifyBelowThreshold(99.4, warningBelow, criticalBelow)).toBe("healthy");
    expect(classifyBelowThreshold(97.5, warningBelow, criticalBelow)).toBe("warning");
    expect(classifyBelowThreshold(92.0, warningBelow, criticalBelow)).toBe("critical");
    expect(classifyBelowThreshold(null, warningBelow, criticalBelow)).toBe("unknown");
    expect(classifyBelowThreshold(Number.POSITIVE_INFINITY, warningBelow, criticalBelow)).toBe(
      "unknown"
    );
  });

  it("classifies upper-bounded gauges against documented cutoffs", () => {
    expect(
      classifyAboveThreshold(
        72,
        CONNECTION_UTILIZATION_THRESHOLDS.warningAbove,
        CONNECTION_UTILIZATION_THRESHOLDS.criticalAbove
      )
    ).toBe("warning");
    expect(
      classifyAboveThreshold(
        25,
        BLOAT_RATIO_THRESHOLDS.warningAbove,
        BLOAT_RATIO_THRESHOLDS.criticalAbove
      )
    ).toBe("critical");
    expect(
      classifyAboveThreshold(
        12,
        REPLICATION_LAG_SECONDS_THRESHOLDS.warningAbove,
        REPLICATION_LAG_SECONDS_THRESHOLDS.criticalAbove
      )
    ).toBe("warning");
    expect(
      classifyAboveThreshold(
        76,
        XID_PERCENT_USED_THRESHOLDS.warningAbove,
        XID_PERCENT_USED_THRESHOLDS.criticalAbove
      )
    ).toBe("critical");
    expect(
      classifyAboveThreshold(
        400,
        LONG_TXN_SECONDS_THRESHOLDS.warningAbove,
        LONG_TXN_SECONDS_THRESHOLDS.criticalAbove
      )
    ).toBe("warning");
    expect(
      classifyAboveThreshold(
        85,
        CHECKPOINT_REQUESTED_PCT_THRESHOLDS.warningAbove,
        CHECKPOINT_REQUESTED_PCT_THRESHOLDS.criticalAbove
      )
    ).toBe("critical");
    expect(classifyAboveThreshold(Number.NaN, 50, 80)).toBe("unknown");
    expect(classifyAboveThreshold(Number.POSITIVE_INFINITY, 50, 80)).toBe("unknown");
  });

  it("maps metric statuses to semantic badge tones", () => {
    expect(metricStatusTone("healthy")).toBe("success");
    expect(metricStatusTone("warning")).toBe("warning");
    expect(metricStatusTone("critical")).toBe("danger");
    expect(metricStatusTone("unknown")).toBe("neutral");
  });
});
