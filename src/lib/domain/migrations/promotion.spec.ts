import { describe, expect, it } from "vitest";
import { promotionItem, promotionRun } from "#lib/testing/api/fixtures/migrations.ts";
import { promotionItemCounts, promotionStep } from "./promotion.ts";

// Phase 6 task 67 (D27): the wizard's step comes from the run — draft and blocked show the
// drift check, ready shows Import until its items carry a target migration, applying follows
// the frames, and the terminal states show their outcome.

describe("promotionStep", () => {
  it.each(["draft", "drift_checking", "blocked"] as const)(
    "shows the drift check for %s",
    (status) => {
      expect(promotionStep(promotionRun({ status }))).toBe("drift");
    }
  );

  it("shows Import for ready until an item carries a target migration", () => {
    expect(promotionStep(promotionRun({ status: "ready", items: [promotionItem()] }))).toBe(
      "import"
    );
    expect(
      promotionStep(
        promotionRun({
          status: "ready",
          items: [promotionItem({ target_migration_id: "a0000000-0000-4000-8000-000000000002" })],
        })
      )
    ).toBe("apply");
  });

  it("shows Apply while applying", () => {
    expect(promotionStep(promotionRun({ status: "applying", items: [promotionItem()] }))).toBe(
      "apply"
    );
  });

  it.each([
    "applied",
    "failed",
    "failed_partial",
    "cancelled",
    "cancelled_after_partial_failure",
    "abandoned",
  ] as const)("shows the outcome for %s", (status) => {
    expect(promotionStep(promotionRun({ status }))).toBe("outcome");
  });
});

describe("promotionItemCounts", () => {
  it("counts each item state, including zeroes", () => {
    expect(
      promotionItemCounts(
        promotionRun({
          items: [
            promotionItem(),
            promotionItem({ status: "applied" }),
            promotionItem({ status: "applied" }),
          ],
        })
      )
    ).toEqual([
      { status: "pending", count: 1 },
      { status: "applying", count: 0 },
      { status: "applied", count: 2 },
      { status: "failed", count: 0 },
    ]);
  });
});
