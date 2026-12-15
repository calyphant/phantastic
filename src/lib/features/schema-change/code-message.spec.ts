import { describe, expect, it } from "vitest";
import { codeGroup } from "#lib/domain/schema-change/codes.ts";
import { schemaChangeMessage } from "./code-message.ts";

// Phase 5 task 6: every registry code has a group and a next step; an unknown code has neither.

describe("schemaChangeMessage", () => {
  it("groups the codes as schema-editor.md's Registry refusals table does", () => {
    expect(codeGroup("STALE_SCHEMA")).toBe("stale");
    expect(codeGroup("CONFIRMATION_INVALID")).toBe("confirmation");
    expect(codeGroup("SCHEMA_CONFLICT_HARD_BLOCK")).toBe("conflict");
    expect(codeGroup("APPLY_LOCK_CONTENTION")).toBe("busy");
    expect(codeGroup("OUTSIDE_APPLY_WINDOW")).toBe("apply_window");
    expect(codeGroup("EXTERNAL_DRIFT_CONFLICT")).toBe("drift");
  });

  it("groups the 2026-12-13 rollback codes with the refusal they belong to", () => {
    expect(codeGroup("APPROVALS_UNSATISFIABLE")).toBe("review");
    expect(codeGroup("INVALID_ROLLBACK_SQL")).toBe("request");
    expect(codeGroup("ROLLBACK_BLOCKED_BY_BASELINE")).toBe("baseline");
    expect(codeGroup("RESTORE_RECORD")).toBe("baseline");
    expect(codeGroup("ROLLBACK_BLOCKED_BY_DEPENDENTS")).toBe("conflict");
    expect(codeGroup("ROLLBACK_TO_PARTIAL_FAILURE")).toBe("failed");
    expect(codeGroup("DRIFT_CAPTURE_ROLLBACK_BARRIER")).toBe("drift");
  });

  it("gives a next step for a known code and nothing for an unknown one", () => {
    expect(schemaChangeMessage("CONFIRMATION_UNAVAILABLE")).toMatch(
      /cannot be confirmed right now/
    );
    expect(schemaChangeMessage("NOT_A_CODE")).toBeNull();
    expect(schemaChangeMessage(null)).toBeNull();
    expect(schemaChangeMessage("toString")).toBeNull();
  });
});
