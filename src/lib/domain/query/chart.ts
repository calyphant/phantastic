import type { DescribedColumn } from "#lib/api/index.ts";

// Chart eligibility and series helpers driven strictly by backend `DescribedColumn.kind` so the
// console never guesses PostgreSQL column types client-side (Phase 7 D14, C1).

export type ChartKind = "line" | "bar" | "scatter";

export interface ChartSelection {
  chartKind: ChartKind;
  xColumn: string;
  yColumn: string;
}

export interface ChartDatum {
  xLabel: string;
  xValue: string | number;
  yValue: number;
}

export interface ChartEligibility {
  eligible: boolean;
  reason: "ok" | "no_columns" | "no_numeric_column" | "insufficient_columns";
  numericColumns: DescribedColumn[];
  dimensionColumns: DescribedColumn[];
  defaultSelection: ChartSelection | null;
}

export function suggestChartKind(xCol: DescribedColumn, yCol: DescribedColumn): ChartKind {
  if (xCol.kind === "temporal" && yCol.kind === "numeric") return "line";
  if (xCol.kind === "numeric" && yCol.kind === "numeric") return "scatter";
  return "bar";
}

/** Determine whether described columns can drive a chart and pick sensible initial axes. */
export function evaluateChartEligibility(columns: readonly DescribedColumn[]): ChartEligibility {
  if (columns.length === 0) {
    return {
      eligible: false,
      reason: "no_columns",
      numericColumns: [],
      dimensionColumns: [],
      defaultSelection: null,
    };
  }
  const numericColumns = columns.filter((c) => c.kind === "numeric");
  if (numericColumns.length === 0) {
    return {
      eligible: false,
      reason: "no_numeric_column",
      numericColumns: [],
      dimensionColumns: [...columns],
      defaultSelection: null,
    };
  }
  if (columns.length < 2) {
    return {
      eligible: false,
      reason: "insufficient_columns",
      numericColumns,
      dimensionColumns: [],
      defaultSelection: null,
    };
  }

  const temporal = columns.find((c) => c.kind === "temporal");
  const categorical = columns.find((c) => c.kind === "categorical");
  const yCol = numericColumns[0];
  const xCol = temporal ?? categorical ?? columns.find((c) => c.name !== yCol.name) ?? columns[0];
  const effectiveY =
    xCol.name === yCol.name ? (numericColumns.find((c) => c.name !== xCol.name) ?? yCol) : yCol;

  return {
    eligible: true,
    reason: "ok",
    numericColumns,
    dimensionColumns: columns.filter((c) => c.name !== effectiveY.name),
    defaultSelection: {
      chartKind: suggestChartKind(xCol, effectiveY),
      xColumn: xCol.name,
      yColumn: effectiveY.name,
    },
  };
}

function toFiniteNumber(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/** Build chart data points from rows using the chosen x/y columns, skipping non-numeric y values. */
export function buildChartSeries(
  rows: readonly Record<string, unknown>[],
  xColumn: DescribedColumn,
  yColumn: DescribedColumn
): ChartDatum[] {
  const out: ChartDatum[] = [];
  for (const row of rows) {
    const y = toFiniteNumber(row[yColumn.name]);
    if (y === null) continue;
    const rawX = row[xColumn.name];
    if (rawX === null || rawX === undefined) continue;
    if (xColumn.kind === "numeric") {
      const x = toFiniteNumber(rawX);
      if (x === null) continue;
      out.push({ xLabel: String(rawX), xValue: x, yValue: y });
    } else {
      const label = String(rawX);
      out.push({ xLabel: label, xValue: label, yValue: y });
    }
  }
  return out;
}
