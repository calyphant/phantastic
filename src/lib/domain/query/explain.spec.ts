import { describe, expect, it } from "vitest";
import { parseExplainPlan } from "./explain.ts";

describe("parseExplainPlan", () => {
  it("parses plain and analyzed/buffered JSON plans recursively", () => {
    const parsed = parseExplainPlan([
      {
        "Planning Time": 0.12,
        "Execution Time": 1.45,
        Plan: {
          "Node Type": "Aggregate",
          "Startup Cost": 10,
          "Total Cost": 11,
          "Plan Rows": 1,
          "Plan Width": 8,
          "Actual Total Time": 1.2,
          "Actual Rows": 1,
          "Actual Loops": 1,
          "Shared Hit Blocks": 4,
          "Shared Read Blocks": 1,
          ExtraUnknownKey: "ignored",
          Plans: [
            {
              "Node Type": "Index Scan",
              "Relation Name": "orders",
              "Index Name": "orders_pkey",
              Filter: "(total > 10)",
            },
          ],
        },
      },
    ]);

    expect(parsed.planningTimeMs).toBe(0.12);
    expect(parsed.executionTimeMs).toBe(1.45);
    expect(parsed.roots).toHaveLength(1);
    const root = parsed.roots[0];
    expect(root.nodeType).toBe("Aggregate");
    expect(root.buffers?.sharedHit).toBe(4);
    expect(root.children[0].relation).toBe("orders");
    expect(root.children[0].filters).toEqual(["Filter: (total > 10)"]);
  });

  it("handles null, empty, and malformed plans gracefully", () => {
    expect(parseExplainPlan(null).roots).toEqual([]);
    expect(parseExplainPlan(undefined).roots).toEqual([]);
    expect(parseExplainPlan([]).roots).toEqual([]);
    expect(parseExplainPlan(["not-an-object"]).roots).toEqual([]);
  });
});
