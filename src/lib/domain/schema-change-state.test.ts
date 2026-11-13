import { describe, expect, it } from "vitest";
import {
  hasRenderableSchemaChangeState,
  isReviewRequiredSchemaChange,
  normalizeSchemaChangeResponse,
} from "./schema-change-state";

describe("normalizeSchemaChangeResponse", () => {
  it("returns empty values, never guesses, for null and malformed input", () => {
    for (const input of [null, undefined, {}, { sql: 4, conflicts: "x", warnings: [1, "ok"] }]) {
      const state = normalizeSchemaChangeResponse(input as never);
      expect(state.status).toBeNull();
      expect(state.conflicts).toEqual([]);
      expect(state.epochs.object_schema_epochs).toEqual([]);
      expect(state.apply_lease_state).toBeNull();
    }
    expect(normalizeSchemaChangeResponse({ warnings: [1, "ok"] }).warnings).toEqual(["ok"]);
  });

  it("reads the migration identity from either spelling the API uses", () => {
    expect(normalizeSchemaChangeResponse({ version: "v3", label: "add index" })).toMatchObject({
      migration_version: "v3",
      migration_label: "add index",
    });
    expect(
      normalizeSchemaChangeResponse({ migration_version: "v4", version: "v3" }).migration_version
    ).toBe("v4");
  });

  it("keeps the epochs the API sent and a numeric predecessor count only", () => {
    const state = normalizeSchemaChangeResponse({
      current_schema_epoch: 7,
      client_schema_epoch: 5,
      stale_scope: "schema",
      changed_columns: ["a", "b"],
      pending_predecessor_count: "3",
    });
    expect(state.epochs).toMatchObject({
      current_schema_epoch: 7,
      client_schema_epoch: 5,
      stale_scope: "schema",
      changed_columns: ["a", "b"],
    });
    expect(state.pending_predecessor_count).toBeNull();
  });
});

describe("isReviewRequiredSchemaChange", () => {
  it("follows what the backend says and never infers it from risk (C1)", () => {
    expect(isReviewRequiredSchemaChange({ requires_confirmation: true })).toBe(true);
    expect(isReviewRequiredSchemaChange({ status: "needs-review" })).toBe(true);
    expect(isReviewRequiredSchemaChange({ status: "schema_changes_required" })).toBe(true);
    expect(isReviewRequiredSchemaChange({ risk_level: "destructive" })).toBe(false);
    expect(isReviewRequiredSchemaChange(null)).toBe(false);
  });
});

describe("hasRenderableSchemaChangeState", () => {
  it("is false for an empty answer and true once the API said anything", () => {
    expect(hasRenderableSchemaChangeState({})).toBe(false);
    expect(hasRenderableSchemaChangeState({ status: "applied" })).toBe(true);
    expect(hasRenderableSchemaChangeState({ sql: ["ALTER TABLE t ADD COLUMN c int"] })).toBe(true);
    expect(hasRenderableSchemaChangeState({ next_actions: [{ code: "x" }] })).toBe(true);
  });
});
