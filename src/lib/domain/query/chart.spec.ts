import { describe, expect, it } from "vitest";
import type { DescribedColumn } from "#lib/api/index.ts";
import { buildChartSeries, evaluateChartEligibility, suggestChartKind } from "./chart.ts";

const day: DescribedColumn = { name: "day", pg_type: "date", kind: "temporal", nullable: false };
const region: DescribedColumn = {
  name: "region",
  pg_type: "text",
  kind: "categorical",
  nullable: false,
};
const rev: DescribedColumn = {
  name: "revenue",
  pg_type: "numeric",
  kind: "numeric",
  nullable: false,
};
const cost: DescribedColumn = {
  name: "cost",
  pg_type: "numeric",
  kind: "numeric",
  nullable: false,
};

describe("chart eligibility and series builder", () => {
  it("picks line for temporal+numeric, bar for categorical+numeric, scatter for numeric+numeric", () => {
    expect(suggestChartKind(day, rev)).toBe("line");
    expect(suggestChartKind(region, rev)).toBe("bar");
    expect(suggestChartKind(cost, rev)).toBe("scatter");
    expect(evaluateChartEligibility([day, rev]).defaultSelection).toEqual({
      chartKind: "line",
      xColumn: "day",
      yColumn: "revenue",
    });
    expect(evaluateChartEligibility([region, rev]).defaultSelection?.chartKind).toBe("bar");
    expect(evaluateChartEligibility([cost, rev]).defaultSelection?.chartKind).toBe("scatter");
  });

  it("reports ineligible when there are no columns, no numeric column, or only one column", () => {
    expect(evaluateChartEligibility([]).reason).toBe("no_columns");
    expect(evaluateChartEligibility([day, region]).reason).toBe("no_numeric_column");
    expect(evaluateChartEligibility([rev]).reason).toBe("insufficient_columns");
  });

  it("builds series skipping invalid y values", () => {
    const series = buildChartSeries(
      [
        { day: "2026-12-01", revenue: "42.5" },
        { day: "2026-12-02", revenue: null },
        { day: "2026-12-03", revenue: 10 },
      ],
      day,
      rev
    );
    expect(series).toEqual([
      { xLabel: "2026-12-01", xValue: "2026-12-01", yValue: 42.5 },
      { xLabel: "2026-12-03", xValue: "2026-12-03", yValue: 10 },
    ]);
  });
});
