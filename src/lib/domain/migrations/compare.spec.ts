import { describe, expect, it } from "vitest";
import type { ChangeKind } from "#lib/api/index.ts";
import {
  changeKindVerb,
  conflictSeverityEntry,
  overlapSeverityEntry,
  resolutionStrategyLabel,
} from "./compare.ts";

// Phase 6 tasks 61 and 63 (D25): every wire value the compare views show has a label, so none
// is rendered raw — conflict and overlap severities, resolution strategies, and the verb a
// schema change kind carries.

describe("conflictSeverityEntry", () => {
  it("labels every severity with its tone", () => {
    expect(conflictSeverityEntry("info").label()).toBe("Info");
    expect(conflictSeverityEntry("info").tone).toBe("neutral");
    expect(conflictSeverityEntry("ordering").label()).toBe("Ordering");
    expect(conflictSeverityEntry("review_required").label()).toBe("Review required");
    expect(conflictSeverityEntry("review_required").tone).toBe("warning");
    expect(conflictSeverityEntry("hard_block").label()).toBe("Hard block");
    expect(conflictSeverityEntry("hard_block").tone).toBe("danger");
  });
});

describe("overlapSeverityEntry", () => {
  it("labels every severity with its tone", () => {
    expect(overlapSeverityEntry("review").label()).toBe("Review");
    expect(overlapSeverityEntry("review").tone).toBe("warning");
    expect(overlapSeverityEntry("hard_blocked").label()).toBe("Hard blocked");
    expect(overlapSeverityEntry("hard_blocked").tone).toBe("danger");
  });
});

describe("resolutionStrategyLabel", () => {
  it("labels every suggested strategy", () => {
    expect(resolutionStrategyLabel("rebase")()).toBe("Rebase");
    expect(resolutionStrategyLabel("squash")()).toBe("Squash");
    expect(resolutionStrategyLabel("rename")()).toBe("Rename");
    expect(resolutionStrategyLabel("accept")()).toBe("Accept");
  });
});

describe("changeKindVerb", () => {
  it("gives every change kind its verb", () => {
    const added: ChangeKind[] = [
      "table_added",
      "column_added",
      "column_not_null_added",
      "index_added",
      "constraint_added",
      "extension_added",
      "enum_added",
      "enum_value_added",
      "sequence_added",
      "foreign_key_added",
    ];
    for (const kind of added) expect(changeKindVerb(kind)()).toBe("Added");
    const dropped: ChangeKind[] = [
      "table_dropped",
      "column_dropped",
      "column_not_null_dropped",
      "index_dropped",
      "constraint_dropped",
      "extension_dropped",
      "enum_dropped",
      "enum_value_removed",
      "sequence_dropped",
      "foreign_key_dropped",
    ];
    for (const kind of dropped) expect(changeKindVerb(kind)()).toBe("Dropped");
    expect(changeKindVerb("column_modified")()).toBe("Modified");
    expect(changeKindVerb("constraint_modified")()).toBe("Modified");
    expect(changeKindVerb("enum_modified")()).toBe("Modified");
    expect(changeKindVerb("foreign_key_modified")()).toBe("Modified");
    expect(changeKindVerb("index_modified")()).toBe("Modified");
    expect(changeKindVerb("column_renamed")()).toBe("Renamed");
    expect(changeKindVerb("column_type_changed")()).toBe("Changed");
    expect(changeKindVerb("column_default_changed")()).toBe("Changed");
    expect(changeKindVerb("primary_key_changed")()).toBe("Changed");
    expect(changeKindVerb("vector_dimension_changed")()).toBe("Changed");
  });
});
