import { QueryClient } from "@tanstack/svelte-query";
import { describe, expect, it, vi } from "vitest";
import { workspace } from "#lib/api/index.ts";
import { scopedKey } from "#lib/features/query/keys.ts";
import { WORKSPACE_ROLE, createRoleRefresh } from "./freshness.ts";

// Task 27: a role refusal or `member_role_changed` for the viewer reloads the role and marks the
// workspace's connection data stale, once per burst and only for that workspace.

const A = "0f3c1c7e-5a21-4c0e-9d49-2b1a6f9d8e10";
const B = "3a9e1f20-6b7c-4d8e-9f01-a2b3c4d5e6f7";

function setup() {
  const queryClient = new QueryClient();
  const keys = {
    aConnections: scopedKey(workspace(A), "connections", "list"),
    aSchema: scopedKey(workspace(A), "schema", "tables"),
    bConnections: scopedKey(workspace(B), "connections", "list"),
  };
  for (const key of Object.values(keys)) queryClient.setQueryData(key, []);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  const invalidate = vi.fn(() => gate);
  const refreshRole = createRoleRefresh({ invalidate, queryClient });
  const stale = (key: readonly unknown[]) => queryClient.getQueryState(key)?.isInvalidated;
  return { keys, invalidate, refreshRole, release, stale };
}

describe("createRoleRefresh", () => {
  it("reloads the role and marks only that workspace's connection data stale", async () => {
    const { keys, invalidate, refreshRole, release, stale } = setup();
    const done = refreshRole(A);
    release();
    await done;
    expect(invalidate).toHaveBeenCalledExactlyOnceWith(WORKSPACE_ROLE);
    expect(stale(keys.aConnections)).toBe(true);
    expect(stale(keys.aSchema)).toBe(false);
    expect(stale(keys.bConnections)).toBe(false);
  });

  it("shares one reload between the refusals of one burst, then reloads again on the next", async () => {
    const { invalidate, refreshRole, release } = setup();
    const first = refreshRole(A);
    expect(refreshRole(A)).toBe(first);
    release();
    await first;
    expect(invalidate).toHaveBeenCalledOnce();
    await refreshRole(A);
    expect(invalidate).toHaveBeenCalledTimes(2);
  });

  it("does not let one workspace's reload stand in for another's", async () => {
    const { refreshRole, release } = setup();
    const a = refreshRole(A);
    const b = refreshRole(B);
    expect(b).not.toBe(a);
    release();
    await Promise.all([a, b]);
  });
});
