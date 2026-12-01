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

  it("gives a next step for a known code and nothing for an unknown one", () => {
    expect(schemaChangeMessage("CONFIRMATION_UNAVAILABLE")).toMatch(
      /cannot be confirmed right now/
    );
    expect(schemaChangeMessage("NOT_A_CODE")).toBeNull();
    expect(schemaChangeMessage(null)).toBeNull();
    expect(schemaChangeMessage("toString")).toBeNull();
  });
});
