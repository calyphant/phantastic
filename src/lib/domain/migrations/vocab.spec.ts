import { describe, expect, it } from "vitest";
import { migrationRow } from "#lib/testing/api/fixtures/migrations.ts";
import { displayStatus, isExternal, originLabel, originOf } from "./vocab.ts";

// Phase 6 task 11 (D5).

describe("displayStatus", () => {
  it("badges a known status, needs-review included", () => {
    expect(displayStatus({ status: "needs-review", status_label: "Needs review" })).toEqual({
      known: true,
      status: "needs-review",
    });
  });

  it("reads null as unknown with the server's label", () => {
    expect(displayStatus({ status: null, status_label: "Waiting" })).toEqual({
      known: false,
      label: "Waiting",
    });
  });

  it("reads a status this build does not know as unknown", () => {
    const status = "quarantined" as ReturnType<typeof migrationRow>["status"];
    expect(displayStatus({ status, status_label: null })).toEqual({ known: false, label: null });
  });
});

describe("origins", () => {
  it("names the nine documented origins and calls anything else Other", () => {
    expect(originOf("query_editor")).toBe("query_editor");
    expect(originOf("compare_v2")).toBe("other");
    expect(originOf(null)).toBe("other");
    expect(originLabel("other")).toBe("Other");
  });

  it("marks an external capture", () => {
    expect(isExternal(migrationRow(1))).toBe(false);
    expect(isExternal(migrationRow(1, { provenance: "external" }))).toBe(true);
    expect(isExternal(migrationRow(1, { actor_kind: "external" }))).toBe(true);
  });
});
