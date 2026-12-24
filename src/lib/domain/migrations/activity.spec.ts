import { describe, expect, it } from "vitest";
import { activityTabs } from "./activity.ts";

// Phase 6 task 75 (D30): a viewer sees Events only; the Deliveries tab joins for owners and
// admins, because the outbox holds write actions (C12).

describe("activityTabs", () => {
  it("shows both tabs to owners and admins, Events only to everyone else", () => {
    expect(activityTabs("owner")).toEqual(["events", "deliveries"]);
    expect(activityTabs("admin")).toEqual(["events", "deliveries"]);
    expect(activityTabs("editor")).toEqual(["events"]);
    expect(activityTabs("viewer")).toEqual(["events"]);
    expect(activityTabs(null)).toEqual(["events"]);
  });
});
