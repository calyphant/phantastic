import { describe, expect, it, vi } from "vitest";
import type {
  ApiFailure,
  ApiResult,
  ApiSuccess,
  MigrationEnvironmentPatchRequest,
  MigrationEnvironmentRequest,
  MigrationEnvironmentResponse,
} from "#lib/api/types.ts";
import {
  createEnvironmentCreateState,
  createEnvironmentEditState,
} from "./environment-modal-state.svelte";

function ok<T>(data: T): ApiSuccess<T> {
  return {
    ok: true,
    data,
    meta: { status: 200, headers: new Headers(), contentType: "application/json" },
  };
}

function domainFailure(status: number, code: string, message = `mock ${code}`): ApiFailure {
  return {
    ok: false,
    error: { error: code, detail: { code, message }, status },
    meta: { status, headers: new Headers(), contentType: "application/json" },
  };
}

function makeEnv(
  overrides: Partial<MigrationEnvironmentResponse> = {}
): MigrationEnvironmentResponse {
  return {
    id: "env-1",
    workspace_id: "ws",
    connection_id: "conn-1",
    name: "staging",
    kind: "staging",
    promotion_order: 1,
    requires_approval: true,
    requires_backup: false,
    created_by: null,
    created_at: null,
    updated_at: null,
    ...overrides,
  };
}

const classifier = vi.fn((failure: ApiFailure) => {
  const detail = failure.error.detail;
  if (
    detail &&
    typeof detail === "object" &&
    !Array.isArray(detail) &&
    "code" in detail &&
    typeof (detail as { code?: unknown }).code === "string"
  ) {
    return (detail as { code: string }).code as "insufficient_role";
  }
  return "unknown" as const;
});

describe("createEnvironmentCreateState", () => {
  it("blocks submit until the required fields are set", async () => {
    const fetch = vi.fn();
    const state = createEnvironmentCreateState({ fetch, classifyFailure: classifier });

    expect(state.canSubmit).toBe(false);
    expect(state.snapshot.errors.name).toContain("required");
    expect(state.snapshot.errors.connectionId).toContain("connection");

    state.setInput({ name: "Staging", connectionId: "conn-1" });
    expect(state.canSubmit).toBe(true);
    expect(fetch).not.toHaveBeenCalled();
    state.dispose();
  });

  it("submits the trimmed payload with the fields the API expects", async () => {
    const fetch = vi.fn<
      (
        body: MigrationEnvironmentRequest,
        signal: AbortSignal
      ) => Promise<ApiResult<MigrationEnvironmentResponse>>
    >(async () => ok(makeEnv({ id: "e1", name: "Staging" })));
    const state = createEnvironmentCreateState({ fetch, classifyFailure: classifier });
    state.setInput({
      name: "  Staging  ",
      connectionId: "conn-1",
      kind: "staging",
      promotionOrder: 2,
    });
    await state.submit();
    expect(fetch).toHaveBeenCalledOnce();
    const [body] = fetch.mock.calls[0];
    expect(body).toEqual({
      connection_id: "conn-1",
      name: "Staging",
      kind: "staging",
      promotion_order: 2,
      requires_approval: true,
      requires_backup: false,
    });
    if (state.snapshot.phase.kind !== "success") throw new Error("expected success");
    expect(state.snapshot.phase.environment.id).toBe("e1");
    state.dispose();
  });

  it("records classifier failure without clearing the input", async () => {
    const fetch = vi.fn(
      async () =>
        domainFailure(
          409,
          "promotion_environment_conflict"
        ) as unknown as ApiResult<MigrationEnvironmentResponse>
    );
    const state = createEnvironmentCreateState({ fetch, classifyFailure: classifier });
    state.setInput({ name: "prod", connectionId: "conn-1", kind: "production" });
    await state.submit();
    if (state.snapshot.phase.kind !== "error") throw new Error("expected error");
    expect(state.snapshot.phase.failureType).toBe("promotion_environment_conflict");
    expect(state.snapshot.input.name).toBe("prod");
    state.dispose();
  });

  it("rejects promotion_order outside the documented range", () => {
    const fetch = vi.fn();
    const state = createEnvironmentCreateState({ fetch, classifyFailure: classifier });
    state.setInput({ name: "x", connectionId: "c", promotionOrder: 10001 });
    expect(state.canSubmit).toBe(false);
    expect(state.snapshot.errors.promotionOrder).toContain("10000");
    state.dispose();
  });

  it("seeds the connection when initialConnectionId is provided", () => {
    const fetch = vi.fn();
    const state = createEnvironmentCreateState({
      fetch,
      classifyFailure: classifier,
      initialConnectionId: "conn-seed",
    });
    expect(state.snapshot.input.connectionId).toBe("conn-seed");
    state.dispose();
  });
});

describe("createEnvironmentEditState", () => {
  it("submits only the fields the user changed", async () => {
    const fetch = vi.fn<
      (
        environmentId: string,
        body: MigrationEnvironmentPatchRequest,
        signal: AbortSignal
      ) => Promise<ApiResult<MigrationEnvironmentResponse>>
    >(async () => ok(makeEnv({ id: "env-1", name: "Prod" })));
    const state = createEnvironmentEditState({
      environment: makeEnv({ id: "env-1", name: "prod" }),
      fetch,
      classifyFailure: classifier,
    });
    state.setInput({ name: "Prod", requiresBackup: true });
    expect(state.canSubmit).toBe(true);
    await state.submit();
    const [id, body] = fetch.mock.calls[0];
    expect(id).toBe("env-1");
    expect(body).toEqual({ name: "Prod", requires_backup: true });
    state.dispose();
  });

  it("blocks submit when nothing was changed", async () => {
    const fetch = vi.fn();
    const state = createEnvironmentEditState({
      environment: makeEnv({ id: "env-1", name: "prod" }),
      fetch,
      classifyFailure: classifier,
    });
    expect(state.canSubmit).toBe(false);
    await state.submit();
    expect(fetch).not.toHaveBeenCalled();
    state.dispose();
  });

  it("records not_found so the caller can drop the row on 404", async () => {
    const fetch = vi.fn(
      async () =>
        domainFailure(
          404,
          "promotion_environment_not_found"
        ) as unknown as ApiResult<MigrationEnvironmentResponse>
    );
    const state = createEnvironmentEditState({
      environment: makeEnv({ id: "env-1", name: "prod" }),
      fetch,
      classifyFailure: classifier,
    });
    state.setInput({ name: "Prod-2" });
    await state.submit();
    if (state.snapshot.phase.kind !== "error") throw new Error("expected error");
    expect(state.snapshot.phase.failureType).toBe("promotion_environment_not_found");
    state.dispose();
  });
});
