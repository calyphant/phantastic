import { describe, expect, it } from "vitest";
import { checkTrigger, triggerBody, type TriggerDraft } from "./trigger-draft.ts";

// Phase 5 task 61 (D34): each rule the server refuses, checked before preview.

const draft = (extra: Partial<TriggerDraft> = {}): TriggerDraft => ({
  name: "touch",
  timing: "BEFORE",
  events: ["UPDATE"],
  level: "ROW",
  updateColumns: [],
  functionSchema: "public",
  functionName: "set_updated_at",
  ...extra,
});

describe("checkTrigger", () => {
  it("passes a plain BEFORE UPDATE row trigger", () => {
    expect(checkTrigger(draft(), "table")).toEqual({});
  });

  it.each([
    [{ name: " " }, "table", { name: "name_required" }],
    [{ functionName: "" }, "table", { function: "function_required" }],
    [{ events: [] }, "table", { events: "event_required" }],
    [{ events: ["UPDATE", "UPDATE"] }, "table", { events: "event_repeated" }],
    [{ timing: "INSTEAD OF" }, "table", { timing: "instead_of_view_only" }],
    [{ timing: "INSTEAD OF", level: "STATEMENT" }, "view", { level: "instead_of_row_only" }],
    [{ events: ["TRUNCATE"] }, "table", { level: "truncate_statement_only" }],
    [
      { events: ["INSERT"], updateColumns: ["a"] },
      "table",
      { update_columns: "update_columns_need_update" },
    ],
  ] as const)("%o on a %s refuses %o", (extra, kind, problems) => {
    expect(checkTrigger(draft(extra as Partial<TriggerDraft>), kind)).toEqual(problems);
  });

  it("takes INSTEAD OF on a view at ROW level", () => {
    expect(checkTrigger(draft({ timing: "INSTEAD OF", events: ["INSERT"] }), "view")).toEqual({});
  });
});

describe("triggerBody", () => {
  it("sends update_columns only with UPDATE", () => {
    expect(triggerBody(draft({ updateColumns: ["action"] }))).toMatchObject({
      update_columns: ["action"],
    });
    expect(
      triggerBody(draft({ events: ["INSERT"], updateColumns: ["action"] }))
    ).not.toHaveProperty("update_columns");
  });
});
