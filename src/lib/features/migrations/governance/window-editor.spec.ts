import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, type Client } from "#lib/api/index.ts";
import { applyWindows } from "#lib/testing/api/fixtures/migrations.ts";
import { SvelteSet } from "svelte/reactivity";
import { WindowEditor } from "./window-editor.svelte.ts";

// Phase 6 task 52 (D21): create and update send the generated bodies with one idempotency key;
// equal times refuse before anything is sent; a malformed-policy refusal is worded as such.

vi.mock("#lib/api/index.ts", async (actual) => {
  const real = await actual<typeof import("#lib/api/index.ts")>();
  return {
    ...real,
    createApplyWindow: vi.fn(),
    updateApplyWindow: vi.fn(),
    deleteApplyWindow: vi.fn(),
  };
});
const api = await import("#lib/api/index.ts");
const create = vi.mocked(api.createApplyWindow);
const update = vi.mocked(api.updateApplyWindow);
const remove = vi.mocked(api.deleteApplyWindow);

const client = {} as Client;
const connectionId = "c0000000-0000-4000-8000-000000000001";
const malformed = () =>
  new ApiError({
    status: 400,
    code: "GOVERNANCE_POLICY_MALFORMED",
    body: { code: "GOVERNANCE_POLICY_MALFORMED", error: "The policy is malformed." },
  });

describe("WindowEditor", () => {
  beforeEach(() => {
    create.mockReset();
    update.mockReset();
    remove.mockReset();
  });

  it("creates a window with sorted days, wire times and the workspace scope", async () => {
    create.mockResolvedValue(applyWindows[0]);
    const editor = new WindowEditor(null);
    editor.name = "Nightly";
    editor.days = new SvelteSet([6, 0]);
    editor.start = "22:00";
    editor.end = "02:00";
    editor.timezone = "Europe/Berlin";
    editor.risks.add("destructive");
    editor.scope = "workspace";
    expect(await editor.save(client, connectionId)).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
    const body = create.mock.calls[0]![2] as Record<string, unknown>;
    expect(body.name).toBe("Nightly");
    expect(body.days_of_week).toEqual([0, 6]);
    expect(body.start_time).toBe("22:00:00");
    expect(body.end_time).toBe("02:00:00");
    expect(body.timezone).toBe("Europe/Berlin");
    expect(body.applies_to_risk_levels).toEqual(["destructive"]);
    expect(body.connection_scope).toBe("workspace");
    expect(body.is_active).toBe(true);
    expect(typeof body.idempotency_key).toBe("string");
    expect((body.idempotency_key as string).length).toBeGreaterThanOrEqual(8);
    expect(editor.saved).toBe(true);
  });

  it("updates a window without a scope and refuses equal times without sending", async () => {
    update.mockResolvedValue(applyWindows[1]);
    const editor = new WindowEditor(applyWindows[1]);
    editor.end = "02:00";
    expect(editor.validationProblem).toBe("Start and end times must be different.");
    expect(await editor.save(client, connectionId)).toBe(false);
    expect(update).not.toHaveBeenCalled();
    editor.end = "06:00";
    expect(await editor.save(client, connectionId)).toBe(true);
    const body = update.mock.calls[0]![3] as Record<string, unknown>;
    expect(body).not.toHaveProperty("connection_scope");
    expect(body.start_time).toBe("02:00:00");
    expect(body.end_time).toBe("06:00:00");
  });

  it("refuses an empty name and no days without sending", async () => {
    const editor = new WindowEditor(null);
    editor.name = "  ";
    expect(editor.validationProblem).toBe("Name");
    expect(await editor.save(client, connectionId)).toBe(false);
    expect(create).not.toHaveBeenCalled();
    editor.name = "Nightly";
    editor.days.clear();
    expect(editor.validationProblem).toBe("Choose at least one day.");
    expect(await editor.save(client, connectionId)).toBe(false);
    expect(create).not.toHaveBeenCalled();
  });

  it("words a malformed-policy refusal instead of showing the code", async () => {
    create.mockRejectedValue(malformed());
    const editor = new WindowEditor(null);
    editor.name = "Nightly";
    expect(await editor.save(client, connectionId)).toBe(false);
    expect(editor.problem).toBe(
      "The window could not be saved: the governance policy is malformed."
    );
  });

  it("deletes with the editor's key", async () => {
    remove.mockResolvedValue({ deleted: true, id: applyWindows[0].id });
    const editor = new WindowEditor(applyWindows[0]);
    expect(await editor.remove(client, connectionId)).toBe(true);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(remove.mock.calls[0]![2]).toBe(applyWindows[0].id);
    expect(typeof remove.mock.calls[0]![3]).toBe("string");
    expect(editor.deleted).toBe(true);
  });
});
