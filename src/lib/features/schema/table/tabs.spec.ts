import { describe, expect, it } from "vitest";
import { tableDetails } from "#lib/testing/api/fixtures/tables.ts";
import { chooseTab, structureLock, tabsFor, TABS } from "./tabs.ts";

// Phase 5 tasks 28 and 29 (D8): the tabs per kind and the extension lock.

describe("table tabs", () => {
  it("gives a table every tab and a view or materialized view three", () => {
    expect(tabsFor("table")).toEqual(TABS);
    expect(tabsFor("view")).toEqual(["columns", "triggers", "definition"]);
    expect(tabsFor("materialized_view")).toEqual(["columns", "triggers", "definition"]);
  });

  it("opens the requested tab only when the kind has it", () => {
    expect(chooseTab("security", "table")).toBe("security");
    expect(chooseTab("security", "view")).toBe("columns");
    expect(chooseTab(null, "table")).toBe("columns");
    expect(chooseTab("nonsense", "table")).toBe("columns");
  });

  it("locks the structure of an extension's table only", () => {
    expect(structureLock(tableDetails.spatial_ref_sys)).toBe("postgis");
    expect(structureLock(tableDetails.users)).toBeNull();
  });
});
